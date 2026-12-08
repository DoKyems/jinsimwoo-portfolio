import MenuApp from "../features/catalog/menu-app";
import { getMenu } from "@/lib/menu-store";
import type { MenuSnapshot } from "@/lib/menu-types";

export const dynamic = "force-dynamic";

export default async function Page() {
  let initialSnapshot: MenuSnapshot | undefined;
  try {
    initialSnapshot = await getMenu();
  } catch {
    // Keep the client retry path available if storage is temporarily unavailable.
  }
  return <MenuApp initialSnapshot={initialSnapshot} />;
}
