/**
 * Node's ESM resolver requires explicit file extensions, but the app's source
 * uses extensionless relative imports (which Next.js/webpack resolves). This
 * hook fills that gap so `node --test` can run the TypeScript modules directly.
 */
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (specifier.startsWith(".") && !/\.[cm]?[jt]sx?$/.test(specifier)) {
      try {
        return await nextResolve(`${specifier}.ts`, context);
      } catch {
        return nextResolve(`${specifier}/index.ts`, context);
      }
    }
    throw error;
  }
}
