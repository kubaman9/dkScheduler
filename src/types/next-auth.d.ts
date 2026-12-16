import type { DefaultSession } from "next-auth";
import type { UserRole } from "@/lib/models/User";

declare module "next-auth" {
  interface Session {
    user?: {
      id: string;
      role: UserRole;
      /** Every role this login holds, main role first. */
      roles: UserRole[];
    } & DefaultSession["user"];
  }

  interface User {
    role?: UserRole;
    roles?: UserRole[];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: UserRole;
    roles?: UserRole[];
    roleCheckedAt?: number;
  }
}
