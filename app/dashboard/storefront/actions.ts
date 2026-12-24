"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { editorSchema, SLUG_RE } from "@/lib/storefront-editor";
import { toSafeVideoEmbed } from "@/lib/video";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type SaveResult = { ok: true; slug: string; savedAt: string } | { ok: false; error: string; field?: string };

export async function saveStorefront(storefrontId: string, input: unknown): Promise<SaveResult> {
  const parsed = editorSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    return { ok: false, error: issue.message, field: issue.path.join(".") };
  }
  const v = parsed.data;
  if (v.video_url && !toSafeVideoEmbed(v.video_url)) {
    return { ok: false, error: "Video must be a YouTube, Vimeo or Loom link.", field: "video_url" };
  }
  if (v.headshot_path && !v.headshot_path.startsWith(`public/headshots/${storefrontId}/`)) {
    return { ok: false, error: "Invalid headshot.", field: "headshot_path" };
  }
  if (v.packages.filter((p) => p.is_featured).length > 1) {
    return { ok: false, error: "Only one package can be highlighted.", field: "packages" };
  }

  const { supabase } = await requireWorkspace();
  const { data: before } = await supabase.from("storefronts").select("slug").eq("id", storefrontId).maybeSingle();
  if (!before) return { ok: false, error: "Storefront not found." };

  const { data: slug, error } = await supabase.rpc("save_storefront", { p_storefront: storefrontId, p: v });
  if (error) {
    if (error.code === "23505") return { ok: false, error: "That link is taken. Try another.", field: "slug" };
    if (error.code === "P0001") return { ok: false, error: `${error.message}. Upgrade to publish more.`, field: "is_published" };
    return { ok: false, error: "Couldn't save. Please try again." };
  }

  // Storefronts are ISR pages: refresh the old and new URL (custom domains rewrite onto the same path).
  for (const s of new Set([before.slug as string, slug as string])) {
    revalidatePath(`/${s}`);
    revalidatePath(`/${s}/opengraph-image`);
  }
  revalidatePath("/dashboard/storefront");
  return { ok: true, slug: slug as string, savedAt: new Date().toISOString() };
}

export async function checkSlug(storefrontId: string, slug: string): Promise<boolean> {
  if (!SLUG_RE.test(slug)) return false;
  const { supabase } = await requireWorkspace();
  const { data } = await supabase.rpc("is_slug_available", { p_slug: slug, p_storefront: storefrontId });
  return data === true;
}

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Upload a headshot to the public bucket. Returns the storage path to put in the form. */
export async function uploadHeadshot(storefrontId: string, formData: FormData):
  Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image." };
  const ext = IMAGE_TYPES[file.type];
  if (!ext) return { ok: false, error: "Use a JPG, PNG or WebP image." };
  if (file.size > 5 * 1024 * 1024) return { ok: false, error: "Images must be under 5 MB." };

  const { supabase } = await requireWorkspace();
  // Membership check under RLS before touching storage with the service role.
  const { data: sf } = await supabase.from("storefronts").select("id").eq("id", storefrontId).maybeSingle();
  if (!sf) return { ok: false, error: "Storefront not found." };

  const objectPath = `headshots/${storefrontId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await createSupabaseAdminClient().storage.from("public")
    .upload(objectPath, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (error) return { ok: false, error: "Upload failed. Please try again." };
  return { ok: true, path: `public/${objectPath}` };
}

/** Another storefront, as a draft (Agency: up to 5; the limit is a database rule). */
export async function addStorefront(): Promise<{ error: string }> {
  const { supabase, workspace, user } = await requireWorkspace();
  const { data: first } = await supabase.from("storefronts").select("timezone").eq("workspace_id", workspace.id).order("created_at").limit(1).maybeSingle();
  const { data, error } = await supabase.from("storefronts").insert({
    workspace_id: workspace.id, owner_user_id: user.id, slug: `va-${crypto.randomUUID().slice(0, 8)}`, display_name: "New storefront", headline: "Virtual assistant",
    timezone: first?.timezone ?? "America/New_York", is_published: false,
  }).select("id").single();
  if (error) return { error: error.code === "P0001" ? "You have all the storefronts your plan includes." : "That didn't work. Please try again." };
  await supabase.from("availability_rules").insert([1, 2, 3, 4, 5].map((weekday) => ({ workspace_id: workspace.id, storefront_id: data.id, weekday, start_time: "09:00", end_time: "17:00" })));
  redirect(`/dashboard/storefront?id=${data.id}`);
}
