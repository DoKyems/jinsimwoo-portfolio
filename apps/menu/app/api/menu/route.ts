import { getMenu, saveMenu } from "@/lib/menu-store";
import { checkWrite, failure, json, readJson } from "@/lib/api";
export async function GET() {
  try {
    return json(await getMenu());
  } catch (error) {
    return failure(error);
  }
}
export async function PUT(request: Request) {
  try {
    checkWrite(request);
    const body = await readJson(request);
    return json(await saveMenu(body, body.revision));
  } catch (error) {
    return failure(error);
  }
}
