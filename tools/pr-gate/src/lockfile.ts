type Packages = Record<string, string>;

interface Lockfile {
  workspaces: Record<string, Record<string, unknown>>;
  packages: Record<string, unknown[]>;
}

/** True when the only difference is which of our own packages use each other. */
export function changesOnlyOwnPackages(before: string, after: string): boolean {
  try {
    return Bun.deepEquals(withoutOwnPackages(before), withoutOwnPackages(after), true);
  } catch {
    return false; // not a lockfile we understand
  }
}

function withoutOwnPackages(text: string) {
  const { workspaces, packages, ...rest } = Bun.JSONC.parse(text) as Lockfile;
  return {
    ...rest,
    workspaces: withoutEmpty(workspaces, ({ name, ...groups }) =>
      withoutEmpty(groups, (group) =>
        isRecord(group)
          ? withoutEmpty(group as Packages, (range) =>
              range.startsWith("workspace:") ? {} : range,
            )
          : group,
      ),
    ),
    packages: withoutEmpty(packages, (entry) =>
      String(entry[0]).includes("@workspace:") ? {} : entry,
    ),
  };
}

function withoutEmpty<T>(record: Record<string, T>, map: (value: T) => unknown) {
  return Object.fromEntries(
    Object.entries(record)
      .map(([key, value]) => [key, map(value)] as const)
      .filter(([, value]) => !isRecord(value) || Object.keys(value).length > 0),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
