import { Genie } from "@/components/genie";
import { Welcome } from "@/components/welcome";
import { getProfile } from "@/commerce";
import { getDb } from "@/db";
import { currentUserId } from "@/lib/http";

export const dynamic = "force-dynamic"; // depends on the login cookie

export default async function Home() {
  const userId = await currentUserId();
  if (!userId) return <Welcome />;
  return <Genie profile={await getProfile(await getDb(), userId)} />;
}
