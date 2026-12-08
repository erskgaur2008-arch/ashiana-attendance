# Student-assigned transport stop addresses

Pickup and drop coordinates and address labels are stored on `student_transport_assignments`. Address lookup runs only when an administrator saves a student's assigned pickup/drop point. GPS route history continues to store coordinates without reverse-geocoding every breadcrumb.

## Capture a student's stop

1. Serve the local application from `localhost` or use its HTTPS deployment, then open **Transport Tracking → Student Assignments**.
2. Select the student, route, and assigned route stop.
3. While standing at the student's pickup point, select **Capture pickup GPS**. Repeat at the student's drop point if it is different.
4. Save the assignment. The address and coordinates are stored with that student's assignment. An administrator can also type an address without GPS.

Browser location permission is required to capture coordinates. If the device cannot provide its current location, type the address manually.

## Automatic address lookup

Reverse lookup uses Geoapify's Reverse Geocoding API. Create an API key and set it as `GEOAPIFY_API_KEY` for the function. With the Supabase CLI local stack, use `supabase/functions/.env` or pass a private env file to `supabase functions serve --env-file`; for hosted development or production, add it to that project's Edge Function secrets. The key is not embedded in the app or uploaded by this deployment. Keep it out of Git and the browser. Without the key, GPS coordinates and manually entered addresses still save, but automatic address labels are not returned. See [Supabase function secrets](https://supabase.com/docs/guides/functions/secrets).

The function sends only the pickup/drop coordinates submitted with a validated student assignment. It does not send live GPS history points to the geocoder. Geoapify documents the [reverse geocoding API](https://apidocs.geoapify.com/docs/geocoding/reverse-geocoding/); check its current plan and attribution terms before enabling it.
