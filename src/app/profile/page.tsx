import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/profile-form";
import { getProfile } from "@/commerce";
import { getDb } from "@/db";
import { currentUserId } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const userId = await currentUserId();
  if (!userId) redirect("/");
  return <ProfileForm initial={await getProfile(await getDb(), userId)} />;
}
