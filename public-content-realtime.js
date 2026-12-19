// Public website content notifications. The broadcast contains table/event names only;
// visitors re-fetch published content through the existing public Edge Functions.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const supabase = createClient(
  "https://oalfzgluqroqbbrulhpr.supabase.co",
  "sb_publishable_PND9f9FKbNrxlEakSgLKYA_5EsqLHkg"
);

const channel = supabase
  .channel("ashiana-public-content")
  .on("broadcast", { event: "content_changed" }, ({ payload }) => {
    const table = payload?.table;
    if (!["public_website_circulars", "public_admission_content", "school_events"].includes(table)) return;
    window.dispatchEvent(new CustomEvent("ashiana:public-content-changed", {
      detail: { table }
    }));
  })
  .subscribe();

window.addEventListener("pagehide", () => {
  supabase.removeChannel(channel);
}, { once: true });
