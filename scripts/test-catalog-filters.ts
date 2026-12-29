import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  filterConfigSchema,
  filterDashboardCatalog,
  filterDbschemaCatalog,
  filterFieldValidationCatalog,
  filterQueryDeclarativeCatalog,
  filterUdfCatalog,
} from '../src/lib/catalog-filter.js';

const require = createRequire(import.meta.url);
const platformTemplates = resolve(import.meta.dirname, '../../platform/generators/lib/templates');
const designerCli = resolve(import.meta.dirname, '../../platform/cli/designer.js');

const dbschema = require(resolve(platformTemplates, 'dbschema-catalog.js')).DBSCHEMA_CATALOG as Record<string, unknown>;
const fieldVal = require(resolve(platformTemplates, 'field-validation-catalog.js')).FIELD_VALIDATION_CATALOG as Record<string, unknown>;
const dashboard = require(resolve(platformTemplates, 'dashboard-catalog.js')).DASHBOARD_CATALOG ??
  require(resolve(platformTemplates, 'dashboard-catalog.js'));
const queryDecl = require(resolve(platformTemplates, 'query-declarative-catalog.js')).QUERY_DECLARATIVE_CATALOG as Record<string, unknown>;
const envMod = require(resolve(platformTemplates, 'db-connection-env.js'));
const configSchema = {
  schemaVersion: '1.0',
  sourceTemplate: 'db-connection.env',
  totalCount: envMod.parseTemplateAsSchema(envMod.DB_CONNECTION_ENV_TEMPLATE).length,
  parameters: envMod.parseTemplateAsSchema(envMod.DB_CONNECTION_ENV_TEMPLATE),
} as Record<string, unknown>;
const udfCatalog = JSON.parse(
  execFileSync(process.execPath, [designerCli, 'catalog'], { encoding: 'utf8' })
) as Record<string, unknown>;

// 1. dbschema filters
{
  const fullLen = JSON.stringify(dbschema).length;
  const authoring = filterDbschemaCatalog(dbschema, { section: 'authoring' });
  const authoringLen = JSON.stringify(authoring).length;
  assert.ok(authoringLen < fullLen * 0.5, `authoring preset (${authoringLen}) should be <50% of full (${fullLen})`);
  assert.ok('fieldTypes' in authoring && 'shorthandSyntax' in authoring && 'auditColumns' in authoring);
  assert.equal('softDelete' in authoring, false);
  assert.equal('document' in authoring, false);

  const multi = filterDbschemaCatalog(dbschema, {
    sections: ['fieldTypes', 'auditColumns'],
  });
  assert.ok('fieldTypes' in multi && 'auditColumns' in multi);
  assert.equal('constraints' in multi, false);

  const named = filterDbschemaCatalog(dbschema, {
    sections: ['fieldTypes', 'relationTypes'],
    name: 'belongsTo',
  });
  assert.equal((named.fieldTypes as unknown[]).length, 0);
  assert.equal((named.relationTypes as unknown[]).length, 1);

  const standalone = filterDbschemaCatalog(dbschema, {
    sections: ['constraints'],
    kind: 'standalone',
  });
  const kinds = new Set((standalone.constraints as Array<{ kind: string }>).map((c) => c.kind));
  assert.deepEqual([...kinds], ['standalone']);
}

// 2. field-validation filters
{
  const fullLen = JSON.stringify(fieldVal).length;
  const strOnly = filterFieldValidationCatalog(fieldVal, { types: ['string'] });
  const strLen = JSON.stringify(strOnly).length;
  assert.ok(strLen < fullLen * 0.55, `string filter (${strLen}) should shrink full (${fullLen})`);
  assert.equal((strOnly.types as unknown[]).length, 1);
  assert.ok('formatPresets' in strOnly);
  assert.equal('dateTimeConfig' in strOnly, false);
  for (const c of strOnly.constraints as Array<{ applicableTypes: string[] }>) {
    assert.ok(c.applicableTypes.includes('all') || c.applicableTypes.includes('string'));
  }

  const numAndDate = filterFieldValidationCatalog(fieldVal, { types: ['decimal', 'date'] });
  assert.equal((numAndDate.types as unknown[]).length, 2);
  assert.ok('dateTimeConfig' in numAndDate);
  assert.equal('formatPresets' in numAndDate, false);
}

// 3. dashboard filters
{
  const dashRoot = (dashboard.DASHBOARD_CATALOG ?? dashboard) as Record<string, unknown>;
  const sliced = filterDashboardCatalog(dashRoot, { sections: ['payloadShape', 'widgetSpec'] });
  assert.ok('payloadShape' in sliced && 'widgetSpec' in sliced);
  assert.equal('cacheSpec' in sliced, false);
}

// 4. query-declarative filters
{
  const byProp = filterQueryDeclarativeCatalog(queryDecl, { property: 'datatablesQuery' });
  assert.equal((byProp.queryProperties as unknown[]).length, 1);
  const bySec = filterQueryDeclarativeCatalog(queryDecl, { section: 'endpointResolution' });
  assert.ok('endpointResolution' in bySec);
  assert.equal('queryProperties' in bySec, false);
}

// 5. udf catalog filters
{
  const multi = filterUdfCatalog(udfCatalog, { sections: ['app-config', 'pages', 'features'] });
  assert.ok('appConfig' in multi && 'pages' in multi && 'features' in multi);
  assert.equal('dashboard' in multi, false);
  assert.equal('fields' in multi, false);
}

// 6. config schema filters
{
  const reqOnly = filterConfigSchema(configSchema, { requiredOnly: true });
  assert.equal(reqOnly.matchedCount, 9);
  const kafka = filterConfigSchema(configSchema, { section: 'kafka' });
  assert.ok(
    (kafka.matchedCount as number) >= 5 &&
      (kafka.matchedCount as number) < (configSchema.totalCount as number)
  );
}

console.log('[test-catalog-filters] all catalog filter assertions passed.');
