import mongoose from "mongoose";
import { env } from "./env";

/**
 * Serverless-safe Mongoose connection.
 *
 * Vercel functions are recycled constantly; without caching we would open a
 * new connection pool on every cold invocation and exhaust the Atlas
 * connection limit. The cache is stashed on `globalThis` so it survives the
 * module re-evaluation that happens during hot reload in dev.
 */
type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

const globalWithMongoose = globalThis as typeof globalThis & {
  __dkfaMongoose?: MongooseCache;
};

const cache: MongooseCache = globalWithMongoose.__dkfaMongoose ?? {
  conn: null,
  promise: null,
};
globalWithMongoose.__dkfaMongoose = cache;

export async function dbConnect(): Promise<typeof mongoose> {
  if (cache.conn) return cache.conn;

  if (!cache.promise) {
    const uri = env.mongodbUri;
    if (!uri) {
      throw new Error("MONGODB_URI is not set. Copy .env.example to .env.local and fill it in.");
    }

    mongoose.set("strictQuery", true);

    cache.promise = mongoose
      .connect(uri, {
        // Keep the pool small: many concurrent lambdas each hold their own.
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10_000,
        // Model registration happens at import time, so buffering commands
        // while the first connection is still opening is what we want.
        bufferCommands: true,
      })
      .then((m) => m);
  }

  try {
    cache.conn = await cache.promise;
  } catch (error) {
    // Let the next request retry instead of caching a rejected promise.
    cache.promise = null;
    throw error;
  }

  return cache.conn;
}

export async function dbDisconnect(): Promise<void> {
  if (cache.conn) {
    await cache.conn.disconnect();
    cache.conn = null;
    cache.promise = null;
  }
}
