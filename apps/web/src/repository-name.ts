/** The folder's own name. Show the full path as well where two could be the same. */
export function repositoryName(path: string): string {
  return path.split(/[\\/]/).findLast(Boolean) ?? path;
}
