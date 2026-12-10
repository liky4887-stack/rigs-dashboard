/* Rig Platform connection config. Empty strings = template mode: the site shows the
   empty rig records read-only, with no sign-in. To connect a Supabase project, paste
   its Project URL and anon public key here (Supabase dashboard > Project Settings >
   API) after running supabase/schema.sql there. The anon key is safe to ship: the
   schema's row-level security blocks every write for anyone but a listed editor and
   every read for signed-out visitors. */
window.RigConfig = {
  supabaseUrl: "https://drhzawvsidkkfobrtlao.supabase.co",
  supabaseAnonKey: "sb_publishable_ri8Zz4qrcjptsmqRatFMjg_Z8l1qvs8",
  /* Worker sign-in account for worker.html: that page asks for a password only and
     signs into this shared account. The address is never rendered on the page; the
     password lives only in Supabase Auth and is typed by the editing team member. */
  workerEmail: "crew-edit-355f9273@rigs-dashboard.netlify.app"
};
