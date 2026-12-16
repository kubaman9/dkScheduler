import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { dbConnect } from "./mongodb";
import { User, type UserRole } from "./models/User";
import { effectiveRoles } from "./roles";
import { env } from "./env";

/** How often a live session re-checks the user's role/active flag in Mongo. */
const ROLE_REFRESH_MS = 5 * 60 * 1000;

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  secret: env.nextAuthSecret,
  pages: { signIn: "/login", error: "/login" },
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials?.email?.trim().toLowerCase();
        const password = credentials?.password ?? "";
        if (!email || !password) return null;

        await dbConnect();
        const user = await User.findOne({ email }).select("+passwordHash").lean();
        if (!user || !user.active) return null;

        const valid = await bcrypt.compare(password, user.passwordHash);
        if (!valid) return null;

        return {
          id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role as UserRole,
          roles: effectiveRoles(user.role, user.roles),
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id;
        token.role = (user as { role?: UserRole }).role ?? "staff";
        token.roles = (user as { roles?: UserRole[] }).roles ?? [token.role];
        token.roleCheckedAt = Date.now();
        return token;
      }

      // Keep long-lived sessions honest: pick up role changes and
      // deactivations without forcing everyone to sign in again.
      const stale = Date.now() - Number(token.roleCheckedAt ?? 0) > ROLE_REFRESH_MS;
      if (token.id && (stale || trigger === "update")) {
        try {
          await dbConnect();
          const fresh = await User.findById(token.id).select("role roles active name").lean();
          if (!fresh || !fresh.active) {
            // Blank the id so `session` below yields an unauthenticated session.
            return { ...token, id: undefined, role: undefined, roles: undefined };
          }
          token.role = fresh.role as UserRole;
          token.roles = effectiveRoles(fresh.role, fresh.roles);
          token.name = fresh.name;
          token.roleCheckedAt = Date.now();
        } catch {
          // A transient DB blip shouldn't sign everyone out; retry next time.
          token.roleCheckedAt = Date.now();
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (!token.id) {
        // Deactivated / deleted account.
        return { ...session, user: undefined } as typeof session;
      }
      if (session.user) {
        session.user.id = String(token.id);
        session.user.role = (token.role as UserRole) ?? "staff";
        session.user.roles = token.roles ?? [session.user.role];
      }
      return session;
    },
  },
};

export function isStaff(role?: UserRole | null): boolean {
  return role === "staff" || role === "admin";
}

export function isMasters(role?: UserRole | null): boolean {
  return role === "masters";
}

export function isAdmin(role?: UserRole | null): boolean {
  return role === "admin";
}
