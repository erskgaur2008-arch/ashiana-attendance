import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const headers = {
  "Access-Control-Allow-Origin": "https://erskgaur2008-arch.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-fee-reminder-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const FCM_TOKEN_URL = "https://oauth2.googleapis.com/token";
type ServiceAccount = { project_id: string; client_email: string; private_key: string };
type Candidate = {
  student_id: string; fee_account_id: string; installment_id: string; enroll_no: string;
  student_name: string; class_name: string; section: string; fee_name: string;
  amount_due_paise: number; due_date: string; reminder_stage: "PRE_DUE_3D" | "DUE_DATE" | "OVERDUE_7D";
};
type Subscription = {
  id: string; platform: "web" | "android"; endpoint: string | null;
  subscription: Record<string, unknown> | null; device_token: string | null;
};
function b64url(value: string | Uint8Array) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (let i=0;i<bytes.length;i+=0x8000) binary += String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
  return btoa(binary).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
}
function pemBytes(pem: string) {
  const clean=pem.replace(/\\n/g,"\n").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
  const raw=atob(clean); return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function fcmToken(account: ServiceAccount) {
  const now=Math.floor(Date.now()/1000);
  const unsigned=b64url(JSON.stringify({alg:"RS256",typ:"JWT"}))+"."+b64url(JSON.stringify({
    iss:account.client_email,scope:FCM_SCOPE,aud:FCM_TOKEN_URL,iat:now,exp:now+3600,
  }));
  const key=await crypto.subtle.importKey("pkcs8",pemBytes(account.private_key),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  const sig=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(unsigned)));
  const response=await fetch(FCM_TOKEN_URL,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+b64url(sig)})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.access_token) throw new Error("FCM OAuth token could not be created");
  return String(data.access_token);
}
async function sendFcm(token:string,projectId:string,deviceToken:string,title:string,body:string,stage:string) {
  const response=await fetch("https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(projectId)+"/messages:send",{
    method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({message:{token:deviceToken,notification:{title,body},
      data:{category:"fee_reminder",reminderStage:stage,url:"/?login=student"},
      android:{priority:"high",notification:{channel_id:"school_updates",sound:"default"}}}})});
  const data=await response.json().catch(()=>({}));
  return {ok:response.ok,status:response.status,detail:String(data?.error?.details?.[0]?.errorCode||data?.error?.status||"")};
}
function serviceAccount():ServiceAccount|null {
  try { const value=JSON.parse(Deno.env.get("FCM_SERVICE_ACCOUNT_JSON")||""); return value?.project_id&&value?.client_email&&value?.private_key?value:null; }
  catch { return null; }
}
function indiaDate() {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const values=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return values.year+"-"+values.month+"-"+values.day;
}
function rupees(paise:number) { return "₹"+(Number(paise||0)/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2}); }
function stageText(stage:Candidate["reminder_stage"]) {
  if(stage==="PRE_DUE_3D") return {title:"Fees Due in 3 Days",prefix:"is due in 3 days"};
  if(stage==="DUE_DATE") return {title:"Fees Due Today",prefix:"is due today"};
  return {title:"Overdue Fees Reminder",prefix:"was due on"};
}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers});
  if(req.method!=="POST") return json({error:"METHOD_NOT_ALLOWED"},405);
  const expected=Deno.env.get("FEE_REMINDER_CRON_SECRET")||"";
  const provided=req.headers.get("x-fee-reminder-secret")||"";
  const url=Deno.env.get("SUPABASE_URL")||"";
  const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  if(!url||!serviceKey) return json({error:"SERVER_CONFIGURATION_ERROR"},503);
  const service=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  // Scheduled calls use the dedicated cron secret. Admin portal calls use a
  // verified Supabase Auth JWT and must map to an active admin_users record.
  let cronAuthorized=false;
  if(expected&&provided.length===expected.length&&crypto.subtle) {
    let diff=0;
    for(let i=0;i<expected.length;i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    cronAuthorized=diff===0;
  }
  if(!cronAuthorized) {
    const authHeader=req.headers.get("Authorization")||"";
    const token=authHeader.startsWith("Bearer ")?authHeader.slice(7):"";
    if(!token) return json({error:"UNAUTHORIZED"},401);
    const {data:userData,error:userError}=await service.auth.getUser(token);
    if(userError||!userData?.user?.email) return json({error:"INVALID_ADMIN_SESSION"},401);
    const email=userData.user.email.trim().toLowerCase();
    const {data:adminRow,error:adminError}=await service.from("admin_users")
      .select("email").eq("email",email).eq("active",true).maybeSingle();
    if(adminError) {
      console.error("Fee reminder Admin authorization lookup failed",adminError.message);
      return json({error:"ADMIN_AUTHORIZATION_FAILED"},500);
    }
    if(!adminRow) return json({error:"ADMIN_PERMISSION_REQUIRED"},403);
  }
  let requestBody:{mode?:string}={};
  try { requestBody=await req.json(); } catch { requestBody={}; }
  const previewMode=requestBody.mode==="preview";
  if(previewMode&&cronAuthorized) return json({error:"PREVIEW_REQUIRES_ADMIN_SESSION"},403);
  const today=indiaDate();
  const {data:candidates,error:candidateError}=await service.rpc("fee_reminder_candidates",{p_today:today});
  if(candidateError) { console.error("Fee reminder candidate lookup failed",candidateError.message); return json({error:"CANDIDATE_LOOKUP_FAILED"},500); }
  const rows=(candidates||[]) as Candidate[];
  const vapidPublic=Deno.env.get("VAPID_PUBLIC_KEY")||"",vapidPrivate=Deno.env.get("VAPID_PRIVATE_KEY")||"",vapidSubject=Deno.env.get("VAPID_SUBJECT")||"";
  const webConfigured=Boolean(vapidPublic&&vapidPrivate&&vapidSubject);
  if(webConfigured) webpush.setVapidDetails(vapidSubject,vapidPublic,vapidPrivate);
  const account=serviceAccount();
  let androidToken="";
  const subscriptionSelect=previewMode?"id,platform,enroll_no,school_code":"id,platform,endpoint,subscription,device_token,enroll_no,school_code";
  const {data:allSubscriptions,error:subError}=await service.from("student_push_subscriptions")
    .select(subscriptionSelect).eq("school_code","ashiana");
  if(subError) { console.error("Fee reminder subscription lookup failed",subError.message); return json({error:"SUBSCRIPTION_LOOKUP_FAILED"},500); }
  const subscriptions=(allSubscriptions||[]) as unknown as (Subscription & {enroll_no:string;school_code:string})[];
  if(previewMode) {
    const normalizeEnroll=(value:string|undefined|null)=>String(value||"").trim().toUpperCase();
    const stageCounts:Record<string,number>={PRE_DUE_3D:0,DUE_DATE:0,OVERDUE_7D:0};
    const eligibleEnrollments=new Set(rows.map(row=>normalizeEnroll(row.enroll_no)).filter(Boolean));
    const eligibleStudents=eligibleEnrollments.size;
    const devicesByStudent=new Map<string,typeof subscriptions>();
    for(const subscription of subscriptions) {
      const enrollment=normalizeEnroll(subscription.enroll_no);
      if(!eligibleEnrollments.has(enrollment)) continue;
      const current=devicesByStudent.get(enrollment)||[];
      current.push(subscription);
      devicesByStudent.set(enrollment,current);
    }
    const registeredStudentsWithDevices=devicesByStudent.size;
    const registeredDeviceMatches=[...devicesByStudent.values()].reduce((sum,list)=>sum+list.length,0);
    const registrationCoveragePercent=eligibleStudents?Math.round(registeredStudentsWithDevices/eligibleStudents*1000)/10:0;
    let totalDuePaise=0;
    const items=rows.map(row=>{
      const matching=devicesByStudent.get(normalizeEnroll(row.enroll_no))||[];
      stageCounts[row.reminder_stage]=(stageCounts[row.reminder_stage]||0)+1;
      totalDuePaise+=Number(row.amount_due_paise||0);
      registeredDeviceMatches+=matching.length;
      return {studentName:row.student_name,className:row.class_name,section:row.section,
        admissionNo:row.enroll_no,feeName:row.fee_name,amountDuePaise:Number(row.amount_due_paise||0),
        dueDate:row.due_date,reminderStage:row.reminder_stage,registeredDevices:matching.length,
        platforms:[...new Set(matching.map(s=>s.platform))]};
    });
    return json({success:true,mode:"preview",date:today,candidates:rows.length,totalDuePaise,
      stageCounts,eligibleStudents,registeredStudentsWithDevices,registeredDeviceMatches,registrationCoveragePercent,
      studentsWithoutRegisteredDevices:Math.max(0,eligibleStudents-registeredStudentsWithDevices),
      items:items.slice(0,200),itemsTruncated:items.length>200,
      writesPerformed:0,pushNotificationsSent:0});
  }
  const stats={date:today,candidates:rows.length,inAppCreated:0,pushSent:0,pushFailed:0,pushSuppressed:0,duplicates:0};
  for(const row of rows) {
    const stage=stageText(row.reminder_stage);
    const title=stage.title;
    const duePhrase=row.reminder_stage==="OVERDUE_7D"?"was due on "+row.due_date:"is due "+(row.reminder_stage==="PRE_DUE_3D"?"on "+row.due_date:"today");
    const message=row.fee_name+" "+duePhrase+". Outstanding balance: "+rupees(row.amount_due_paise)+". Please open Ashiana Attendance to pay.";

    // Inbox reminders are idempotent on their student/installment/stage key.
    // A previous inbox write must not prevent independent push delivery.
    const {data:inAppReminder,error:inAppError}=await service.from("fee_student_reminders").upsert({
      school_code:"ashiana",student_id:row.student_id,fee_account_id:row.fee_account_id,
      installment_id:row.installment_id,reminder_stage:row.reminder_stage,title,message,
      amount_due_paise:row.amount_due_paise,due_date:row.due_date,
    },{onConflict:"student_id,installment_id,reminder_stage",ignoreDuplicates:true})
      .select("id").maybeSingle();
    if(inAppError) {
      console.error("In-app reminder save failed",inAppError.message);
    } else if(inAppReminder) {
      stats.inAppCreated++;
    } else {
      stats.duplicates++;
    }
    const {error:inAppAttemptError}=await service.from("fee_reminder_attempts").upsert({
      fee_account_id:row.fee_account_id,installment_id:row.installment_id,reminder_kind:"IN_APP",
      reminder_stage:row.reminder_stage,due_date:row.due_date,
      outcome:inAppError?"FAILED":"SENT",
      reason:inAppError?"IN_APP_SAVE_FAILED":null,
      sent_at:inAppError?null:new Date().toISOString(),
    },{onConflict:"fee_account_id,installment_id,reminder_kind,reminder_stage,due_date"});
    if(inAppAttemptError) console.error("In-app reminder status update failed",inAppAttemptError.message);

    const normalizeEnroll=(value:string|undefined|null)=>String(value||"").trim().toUpperCase();
    const matching=subscriptions.filter(s=>normalizeEnroll(s.enroll_no)===normalizeEnroll(row.enroll_no));
    if(!matching.length) {
      stats.pushSuppressed++;
      console.warn("Fee reminder push suppressed: no matching registered device", {
        stage:row.reminder_stage,
        subscriptionCount:subscriptions.length,
        candidateEnrollmentPresent:Boolean(normalizeEnroll(row.enroll_no)),
      });
      const {error:summaryError}=await service.from("fee_reminder_attempts").upsert({
        fee_account_id:row.fee_account_id,installment_id:row.installment_id,reminder_kind:"PUSH",
        reminder_stage:row.reminder_stage,due_date:row.due_date,outcome:"SUPPRESSED",
        reason:"NO_REGISTERED_DEVICE",sent_at:null,
      },{onConflict:"fee_account_id,installment_id,reminder_kind,reminder_stage,due_date"});
      if(summaryError) console.error("Fee reminder suppression status update failed",summaryError.message);
      continue;
    }

    let webSent=0,androidSent=0,failed=0,claimed=0,alreadyHandled=0;
    if(matching.some(s=>s.platform==="android")&&account&&!androidToken) {
      try { androidToken=await fcmToken(account); }
      catch(e) { console.error("FCM setup failed",(e as Error).message); }
    }
    const jobs:Promise<void>[]=[];
    const finishDelivery=async(deliveryId:string,outcome:"SENT"|"FAILED",reason:string|null)=>{
      const {error}=await service.from("fee_reminder_push_deliveries").update({
        outcome,last_error:reason,locked_until:null,
        sent_at:outcome==="SENT"?new Date().toISOString():null,updated_at:new Date().toISOString(),
      }).eq("id",deliveryId);
      if(error) console.error("Fee reminder delivery status update failed",error.message);
    };
    for(const sub of matching) {
      const {data:deliveryId,error:claimError}=await service.rpc("claim_fee_reminder_push_delivery",{
        p_fee_account_id:row.fee_account_id,
        p_installment_id:row.installment_id,
        p_reminder_stage:row.reminder_stage,
        p_due_date:row.due_date,
        p_subscription_id:sub.id,
      });
      if(claimError) {
        failed++;
        console.error("Fee reminder device claim failed",claimError.message);
        continue;
      }
      if(!deliveryId) {
        alreadyHandled++;
        continue;
      }
      claimed++;

      if(sub.platform==="web") {
        if(!webConfigured||!sub.subscription) {
          failed++;
          await finishDelivery(deliveryId,"FAILED",!webConfigured?"VAPID_NOT_CONFIGURED":"WEB_SUBSCRIPTION_MISSING");
          console.error("Fee reminder web push unavailable",{
            vapidConfigured:webConfigured,subscriptionAvailable:Boolean(sub.subscription),
          });
          continue;
        }
        jobs.push(webpush.sendNotification(
          sub.subscription as {endpoint:string;keys:{p256dh:string;auth:string}},
          JSON.stringify({title,body:message,category:"fee_reminder",tag:"fee:"+row.installment_id+":"+row.reminder_stage,url:"/?login=student"})
        ).then(async()=>{
          webSent++;
          await finishDelivery(deliveryId,"SENT",null);
        }).catch(async(e:unknown)=>{
          failed++;
          const status=Number((e as {statusCode?:number}).statusCode||0);
          await finishDelivery(deliveryId,"FAILED","WEB_PUSH_"+(status||"ERROR"));
          console.error("Fee reminder web push failed",{status,errorName:String((e as {name?:string}).name||"Error")});
          if(status===404||status===410) {
            const {error}=await service.from("student_push_subscriptions").delete().eq("id",sub.id);
            if(error) console.warn("Invalid web subscription cleanup failed",{code:error.code||"UNKNOWN"});
          }
        }));
      } else if(sub.platform==="android") {
        if(!account||!androidToken||!sub.device_token) {
          failed++;
          await finishDelivery(deliveryId,"FAILED",!account?"FCM_SERVICE_ACCOUNT_MISSING":!androidToken?"FCM_ACCESS_TOKEN_UNAVAILABLE":"ANDROID_DEVICE_TOKEN_MISSING");
          console.error("Fee reminder Android push unavailable",{
            serviceAccountConfigured:Boolean(account),accessTokenAvailable:Boolean(androidToken),
            deviceTokenAvailable:Boolean(sub.device_token),
          });
          continue;
        }
        jobs.push(sendFcm(androidToken,account.project_id,sub.device_token,title,message,row.reminder_stage).then(async result=>{
          if(result.ok) {
            androidSent++;
            await finishDelivery(deliveryId,"SENT",null);
          } else {
            failed++;
            await finishDelivery(deliveryId,"FAILED","FCM_"+(result.detail||result.status||"UNKNOWN"));
            console.error("Fee reminder Android push failed",{status:result.status,code:result.detail||"UNKNOWN"});
            if(result.detail==="UNREGISTERED"||result.status===404) {
              try {
                const {error}=await service.from("student_push_subscriptions").delete().eq("id",sub.id);
                if(error) console.warn("Invalid Android subscription cleanup failed",{code:error.code||"UNKNOWN"});
              } catch {
                console.warn("Invalid Android subscription cleanup threw");
              }
            }
          }
        }).catch(async(error:unknown)=>{
          failed++;
          await finishDelivery(deliveryId,"FAILED","FCM_REQUEST_ERROR");
          console.error("Fee reminder Android push request threw",{
            errorName:error instanceof Error?error.name:"UnknownError",
          });
        }));
      } else {
        failed++;
        await finishDelivery(deliveryId,"FAILED","UNSUPPORTED_PUSH_PLATFORM");
      }
    }
    for(let i=0;i<jobs.length;i+=20) await Promise.allSettled(jobs.slice(i,i+20));
    const sent=webSent+androidSent;
    stats.pushSent+=sent;
    stats.pushFailed+=failed;
    if(claimed>0) {
      const {error:summaryError}=await service.from("fee_reminder_attempts").upsert({
        fee_account_id:row.fee_account_id,installment_id:row.installment_id,reminder_kind:"PUSH",
        reminder_stage:row.reminder_stage,due_date:row.due_date,
        outcome:failed>0?"FAILED":"SENT",
        reason:failed>0?(sent>0?"PARTIAL_DELIVERY_FAILED":"NO_DELIVERY_SUCCEEDED"):null,
        sent_at:sent>0?new Date().toISOString():null,
      },{onConflict:"fee_account_id,installment_id,reminder_kind,reminder_stage,due_date"});
      if(summaryError) console.error("Fee reminder push summary update failed",summaryError.message);
    }
    console.info("Fee reminder delivery summary",{
      stage:row.reminder_stage,webSent,androidSent,failed,
      matchedSubscriptions:matching.length,claimed,alreadyHandled,
    });
  }
  return json({success:true,...stats});
});
