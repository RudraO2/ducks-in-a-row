/** Keep the caller's deadline even when a service ignores its own timeout. */
export async function within<T>(deadline: number, run: () => Promise<T>): Promise<T> {
  if (deadline === Infinity) return run();
  const left = deadline - Date.now();
  if (left <= 0) throw new Error('The request timed out');
  let timer: NodeJS.Timeout | undefined;
  const stop = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The request timed out')), left);
  });
  try {
    return await Promise.race([run(), stop]);
  } finally {
    clearTimeout(timer);
  }
}
