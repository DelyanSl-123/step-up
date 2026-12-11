/** Runs once when the server starts: refuse to start with unsafe production settings. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { productionConfigProblems } = await import("@/lib/env");
  const problems = productionConfigProblems();
  if (problems.length) {
    console.error(`Refusing to start – fix these settings:\n - ${problems.join("\n - ")}`);
    throw new Error("Unsafe production configuration");
  }
}
