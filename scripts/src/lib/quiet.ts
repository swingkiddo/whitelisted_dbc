/**
 * Import this before the Solana packages. bigint-buffer, one of their dependencies, warns when it has
 * no native build and tells the reader to rebuild it. Its JavaScript version works, so drop the warning.
 */
const warn = console.warn
console.warn = (...args: unknown[]) => {
  if (!String(args[0]).startsWith('bigint: Failed to load bindings')) warn(...args)
}
