export interface PromptSkillRef {
  readonly id: string;
  readonly slug: string;
}

export interface PromptMaterialRef {
  readonly id: string;
  readonly title: string;
}

export interface ParsedPromptReferences {
  readonly skillSlugs: ReadonlyArray<string>;
  readonly materialTokens: ReadonlyArray<string>;
  readonly resolvedSkillIds: ReadonlyArray<string>;
  readonly resolvedMaterialIds: ReadonlyArray<string>;
  readonly cleanedQuery: string;
}

function normalizeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-');
}

export class PromptReferenceParser {
  public static parse(
    input: string,
    catalog?: {
      skills?: ReadonlyArray<PromptSkillRef>;
      materials?: ReadonlyArray<PromptMaterialRef>;
    },
  ): ParsedPromptReferences {
    const skillSlugs: string[] = [];
    const seenSlugs = new Set<string>();

    const skillRegex = /(?:^|\s)\/([a-zA-Z0-9][a-zA-Z0-9_-]*)/g;
    let match: RegExpExecArray | null;
    while ((match = skillRegex.exec(input)) !== null) {
      const slug = match[1].trim().toLowerCase();
      if (slug && !seenSlugs.has(slug)) {
        seenSlugs.add(slug);
        skillSlugs.push(slug);
      }
    }

    const materialTokens: string[] = [];
    const seenMaterials = new Set<string>();

    const materialRegex = /(?:^|\s)@(?:"([^"]+)"|([^\s@]+))/g;
    while ((match = materialRegex.exec(input)) !== null) {
      const rawToken = (match[1] ?? match[2] ?? '').trim();
      const dedupKey = normalizeToken(rawToken);
      if (rawToken && dedupKey && !seenMaterials.has(dedupKey)) {
        seenMaterials.add(dedupKey);
        materialTokens.push(rawToken);
      }
    }

    const resolvedSkillIds: string[] = [];
    const seenSkillIds = new Set<string>();
    if (catalog?.skills && skillSlugs.length > 0) {
      for (const slug of skillSlugs) {
        const found = catalog.skills.find((s) => s.slug.trim().toLowerCase() === slug);
        if (found && !seenSkillIds.has(found.id)) {
          seenSkillIds.add(found.id);
          resolvedSkillIds.push(found.id);
        }
      }
    }

    const resolvedMaterialIds: string[] = [];
    const seenMaterialIds = new Set<string>();
    if (catalog?.materials && materialTokens.length > 0) {
      for (const token of materialTokens) {
        const normToken = normalizeToken(token);
        const found = catalog.materials.find((m) => {
          if (m.id === token || m.id.toLowerCase() === token.toLowerCase()) return true;
          const normTitle = normalizeToken(m.title);
          return (
            normTitle === normToken ||
            m.title.trim().toLowerCase() === token.toLowerCase() ||
            normTitle.includes(normToken)
          );
        });
        if (found && !seenMaterialIds.has(found.id)) {
          seenMaterialIds.add(found.id);
          resolvedMaterialIds.push(found.id);
        }
      }
    }

    const cleanedQuery = input
      .replace(/(?:^|\s)\/[a-zA-Z0-9][a-zA-Z0-9_-]*/g, ' ')
      .replace(/(?:^|\s)@(?:"[^"]+"|[^\s@]+)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      skillSlugs,
      materialTokens,
      resolvedSkillIds,
      resolvedMaterialIds,
      cleanedQuery,
    };
  }
}
