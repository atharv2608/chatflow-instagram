import { handleAuth } from "@/lib/auth";
import { auth } from "@/lib/server";

const handler = (request: Request) => handleAuth(auth, request);
export { handler as GET, handler as POST };
