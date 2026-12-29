export const DBSCHEMA_SECTIONS = [
  'defineModelOptions',
  'fieldTypes',
  'constraints',
  'relationTypes',
  'referentialActions',
  'checkOperations',
  'auditColumns',
  'softDelete',
  'document',
  'abbreviations',
  'shorthandSyntax',
  'namingRules',
  'dialectSupport',
] as const;

export type DbschemaSection = (typeof DBSCHEMA_SECTIONS)[number];

export const DBSCHEMA_ARRAY_SECTIONS = new Set<DbschemaSection>([
  'defineModelOptions',
  'fieldTypes',
  'constraints',
  'relationTypes',
  'referentialActions',
  'checkOperations',
  'dialectSupport',
]);

export const DBSCHEMA_AUTHORING_SECTIONS: readonly DbschemaSection[] = [
  'defineModelOptions',
  'fieldTypes',
  'shorthandSyntax',
  'constraints',
  'relationTypes',
  'referentialActions',
  'checkOperations',
  'auditColumns',
];

const AUTHORING_CORE_MODEL_OPTIONS = new Set([
  'schema',
  'fields',
  'relations',
  'indexes',
  'uniques',
  'checks',
]);

export const FIELD_VALIDATION_SECTIONS = [
  'types',
  'constraints',
  'formatPresets',
  'auditColumns',
  'dateTimeConfig',
  'messageOverridePattern',
] as const;

export type FieldValidationSection = (typeof FIELD_VALIDATION_SECTIONS)[number];

export const DASHBOARD_SECTIONS = [
  'payloadShape',
  'widgetSpec',
  'paramSpec',
  'scalarCollapseRules',
  'commonWidgetPatterns',
  'namingConvention',
  'urlPattern',
  'fileReferenceConvention',
  'placeholderConvention',
  'cacheSpec',
] as const;

export type DashboardSection = (typeof DASHBOARD_SECTIONS)[number];

export const QUERY_DECLARATIVE_SECTIONS = [
  'queryProperties',
  'endpointResolution',
  'fileReferenceConvention',
] as const;

export type QueryDeclarativeSection = (typeof QUERY_DECLARATIVE_SECTIONS)[number];

export const UDF_SECTIONS = [
  'fields',
  'navigation',
  'app-config',
  'dashboard',
  'features',
  'pages',
] as const;

export type UdfSection = (typeof UDF_SECTIONS)[number];

const UDF_SECTION_KEY_MAP: Record<UdfSection, string> = {
  fields: 'fields',
  navigation: 'navigation',
  'app-config': 'appConfig',
  dashboard: 'dashboard',
  features: 'features',
  pages: 'pages',
};

function uniqueList<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function copyMeta(root: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (k in root) out[k] = root[k];
  }
  return out;
}

export function resolveDbschemaSections(
  section?: DbschemaSection | 'authoring',
  sections?: readonly DbschemaSection[]
): { selected: DbschemaSection[] | null; isAuthoringPreset: boolean } {
  const isAuthoringPreset = section === 'authoring' && (!sections || sections.length === 0);
  const combined: DbschemaSection[] = [];
  if (section && section !== 'authoring') combined.push(section);
  if (section === 'authoring') combined.push(...DBSCHEMA_AUTHORING_SECTIONS);
  if (sections && sections.length > 0) combined.push(...sections);
  if (combined.length === 0) return { selected: null, isAuthoringPreset: false };
  return { selected: uniqueList(combined), isAuthoringPreset };
}

export function filterDbschemaCatalog(
  raw: Record<string, unknown>,
  opts: {
    section?: DbschemaSection | 'authoring';
    sections?: readonly DbschemaSection[];
    name?: string;
    kind?: 'standalone' | 'value';
  }
): Record<string, unknown> {
  const { selected, isAuthoringPreset } = resolveDbschemaSections(opts.section, opts.sections);
  if (!selected) return raw;

  const out = copyMeta(raw, ['schemaVersion', 'source', 'summary']);
  for (const sec of selected) {
    if (!(sec in raw)) continue;
    let value = raw[sec];

    if (isAuthoringPreset && sec === 'defineModelOptions' && Array.isArray(value)) {
      value = value.filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          AUTHORING_CORE_MODEL_OPTIONS.has(String((item as Record<string, unknown>).name ?? ''))
      );
    }

    if (opts.kind && sec === 'constraints' && Array.isArray(value)) {
      value = value.filter(
        (item) => item && typeof item === 'object' && (item as Record<string, unknown>).kind === opts.kind
      );
    }

    if (opts.name && DBSCHEMA_ARRAY_SECTIONS.has(sec) && Array.isArray(value)) {
      value = value.filter(
        (item) => item && typeof item === 'object' && (item as Record<string, unknown>).name === opts.name
      );
    }

    out[sec] = value;
  }
  if ('documentationUrl' in raw) out.documentationUrl = raw.documentationUrl;
  return out;
}

export function filterFieldValidationCatalog(
  raw: Record<string, unknown>,
  opts: {
    section?: FieldValidationSection;
    sections?: readonly FieldValidationSection[];
    types?: readonly string[];
  }
): Record<string, unknown> {
  const requestedSections = uniqueList([
    ...(opts.section ? [opts.section] : []),
    ...(opts.sections ?? []),
  ]);
  const requestedTypes = opts.types?.length
    ? new Set(opts.types.map((t) => t.trim().toLowerCase()).filter(Boolean))
    : null;

  // Default sections when `types` is provided without explicit section(s):
  // return matching `types`, matching `constraints`, `messageOverridePattern`,
  // plus `formatPresets` (when `string` is requested) and `dateTimeConfig` (when a temporal type is requested).
  let activeSections: FieldValidationSection[];
  if (requestedSections.length > 0) {
    activeSections = requestedSections;
  } else if (requestedTypes) {
    activeSections = ['types', 'constraints', 'messageOverridePattern'];
    if (requestedTypes.has('string')) activeSections.push('formatPresets');
    if (
      requestedTypes.has('date') ||
      requestedTypes.has('datetime') ||
      requestedTypes.has('timestamp') ||
      requestedTypes.has('timestamptz') ||
      requestedTypes.has('time')
    ) {
      activeSections.push('dateTimeConfig');
    }
  } else {
    return raw;
  }

  const out = copyMeta(raw, ['schemaVersion', 'source', 'summary']);
  for (const sec of activeSections) {
    if (!(sec in raw)) continue;
    let value = raw[sec];

    if (requestedTypes && sec === 'types' && Array.isArray(value)) {
      value = value.filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          requestedTypes.has(String((item as Record<string, unknown>).name ?? '').toLowerCase())
      );
    } else if (requestedTypes && sec === 'constraints' && Array.isArray(value)) {
      value = value.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const app = (item as Record<string, unknown>).applicableTypes;
        if (!Array.isArray(app)) return true;
        return app.some((t) => {
          const norm = String(t).toLowerCase();
          return norm === 'all' || requestedTypes.has(norm);
        });
      });
    }

    out[sec] = value;
  }
  if ('documentationUrl' in raw) out.documentationUrl = raw.documentationUrl;
  return out;
}

export function filterDashboardCatalog(
  raw: Record<string, unknown>,
  opts: {
    section?: DashboardSection;
    sections?: readonly DashboardSection[];
  }
): Record<string, unknown> {
  const active = uniqueList([
    ...(opts.section ? [opts.section] : []),
    ...(opts.sections ?? []),
  ]);
  if (active.length === 0) return raw;

  const out = copyMeta(raw, ['schemaVersion', 'source', 'summary']);
  for (const sec of active) {
    if (sec in raw) out[sec] = raw[sec];
  }
  if ('documentationUrl' in raw) out.documentationUrl = raw.documentationUrl;
  return out;
}

export function filterQueryDeclarativeCatalog(
  raw: Record<string, unknown>,
  opts: {
    section?: QueryDeclarativeSection;
    sections?: readonly QueryDeclarativeSection[];
    property?: string;
  }
): Record<string, unknown> {
  const active = uniqueList([
    ...(opts.section ? [opts.section] : []),
    ...(opts.sections ?? []),
  ]);
  const propFilter = opts.property?.trim();
  if (active.length === 0 && !propFilter) return raw;

  const sectionsToCopy: readonly QueryDeclarativeSection[] =
    active.length > 0 ? active : QUERY_DECLARATIVE_SECTIONS;

  const out = copyMeta(raw, ['schemaVersion', 'source', 'summary']);
  for (const sec of sectionsToCopy) {
    if (!(sec in raw)) continue;
    let value = raw[sec];
    if (propFilter && sec === 'queryProperties' && Array.isArray(value)) {
      const target = propFilter.toLowerCase();
      value = value.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Record<string, unknown>;
        return (
          String(rec.name ?? '').toLowerCase() === target ||
          String(rec.nestedPath ?? '').toLowerCase() === target
        );
      });
    }
    out[sec] = value;
  }
  if ('documentationUrl' in raw) out.documentationUrl = raw.documentationUrl;
  return out;
}

export function filterUdfCatalog(
  raw: Record<string, unknown>,
  opts: {
    section?: UdfSection | 'all';
    sections?: readonly UdfSection[];
  }
): Record<string, unknown> {
  const active = uniqueList([
    ...(opts.section && opts.section !== 'all' ? [opts.section] : []),
    ...(opts.sections ?? []),
  ]);
  if (active.length === 0) return raw;

  const out = copyMeta(raw, ['udfCatalogVersion']);
  for (const sec of active) {
    const key = UDF_SECTION_KEY_MAP[sec];
    if (key in raw) out[key] = raw[key];
  }
  return out;
}

export function filterConfigSchema(
  raw: Record<string, unknown>,
  opts: {
    section?: string;
    sections?: readonly string[];
    requiredOnly?: boolean;
    name?: string;
  }
): Record<string, unknown> {
  const secFilters = uniqueList(
    [...(opts.section ? [opts.section] : []), ...(opts.sections ?? [])]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  const nameFilter = opts.name?.trim().toLowerCase();
  const reqOnly = opts.requiredOnly === true;

  if (secFilters.length === 0 && !nameFilter && !reqOnly) return raw;

  const params = Array.isArray(raw.parameters) ? raw.parameters : [];
  const filtered = params.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const rec = item as Record<string, unknown>;
    if (reqOnly && rec.required !== true) return false;
    if (secFilters.length > 0) {
      const itemSec = String(rec.section ?? '').toLowerCase();
      if (!secFilters.some((f) => itemSec.includes(f))) return false;
    }
    if (nameFilter) {
      const itemName = String(rec.name ?? '').toLowerCase();
      if (!itemName.includes(nameFilter)) return false;
    }
    return true;
  });

  const allSections = uniqueList(
    params
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
      .map((p) => String(p.section ?? ''))
      .filter(Boolean)
  );

  return {
    ...copyMeta(raw, ['schemaVersion', 'sourceTemplate', 'totalCount']),
    matchedCount: filtered.length,
    availableSections: allSections,
    parameters: filtered,
  };
}
