export declare const root: string
export declare function listFiles(): string[]
export declare function globToRegExp(glob: string): RegExp
export declare function buildGraph(options?: { files?: string[]; read?: (file: string) => string }): {
  files: string[]
  imports: Map<string, Set<string>>
  closure: (entries: Iterable<string>, options?: { lazy?: boolean }) => Set<string>
  dependents: (entries: Iterable<string>) => Set<string>
  resolveFile: (from: string, specifier: string) => string | undefined
}
