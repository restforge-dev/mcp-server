import { z } from 'zod';
import { access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { execProcess } from '../../lib/exec.js';
import {
  DBSCHEMA_ARRAY_SECTIONS,
  DBSCHEMA_SECTIONS,
  filterDbschemaCatalog,
  resolveDbschemaSections,
} from '../../lib/catalog-filter.js';

export function registerCodegenGetDbschemaCatalog(server: McpServer): void {
  server.registerTool(
    'codegen_get_dbschema_catalog',
    {
      title: 'Get dbschema-kit Catalog',
      description: `Get the authoritative JSON catalog of the SDF syntax (dbschema-kit defineModel): options, field types and modifiers, constraints, relations, referential actions, checks, audit columns, soft-delete contract, shorthand syntax, naming rules, and dialect support. Sourced from the installed platform, so use it as ground truth and do not invent syntax.

USE WHEN:
- Before writing or editing schema/<table>.js, once the fields are settled: pass section="authoring" or sections=[...] for only the slices the file needs, once per session
- The user asks about SDF syntax: defineModel, shorthand such as 'string:36 pk' or 'decimal:15,2 default:0', relations, uniques, checks, onDelete ("field type apa saja")
- Audit columns or soft-delete in the schema layer (section="softDelete")
- Transaction document lock block in the schema layer (section="document")
- Readable master codes built from a name, such as a category code (section="abbreviations")
- Which dialects are supported (section="dialectSupport")

DO NOT USE FOR:
- Validating a schema file -> 'codegen_dbschema_validate'
- Listing models, DDL, migrate, introspect -> 'codegen_dbschema_models' / 'codegen_dbschema_generate_ddl' / 'codegen_dbschema_migrate' / 'codegen_dbschema_introspect'
- RDF rules -> 'codegen_get_field_validation_catalog' / 'codegen_get_query_declarative_catalog'; dashboard spec -> 'codegen_get_dashboard_catalog'
- Live tables -> 'codegen_list_tables' / 'codegen_describe_table'

NOTES:
- Filter with section="authoring" (core defineModel options, fieldTypes, shorthandSyntax, constraints, relationTypes, referentialActions, checkOperations, auditColumns) or sections=[...] to avoid loading the full catalog.
- UUID PK/FK columns are string:36 (uuid is only for introspected native UUID). Foreign keys go in relations as belongsTo (localKey, references, onDelete), never inline fk:.`,
      inputSchema: {
        cwd: z
          .string()
          .min(1)
          .describe('Absolute path of the project folder (must contain node_modules/@restforgejs/platform)'),
        section: z
          .enum([...DBSCHEMA_SECTIONS, 'authoring'])
          .optional()
          .describe(
            'Filter to one catalog section, or "authoring" for the core table-authoring bundle (core defineModelOptions, fieldTypes, shorthandSyntax, constraints, relationTypes, referentialActions, checkOperations, auditColumns). Omit only when the full catalog is genuinely needed.'
          ),
        sections: z
          .array(z.enum(DBSCHEMA_SECTIONS))
          .min(1)
          .optional()
          .describe(
            'Filter to multiple catalog sections in a single call (e.g. ["fieldTypes", "shorthandSyntax", "auditColumns"]). Avoids loading the full catalog or making repeated calls.'
          ),
        name: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Filter array sections by exact name (e.g. "string", "belongsTo", "cascade"). Valid with defineModelOptions, fieldTypes, constraints, relationTypes, referentialActions, checkOperations, or dialectSupport.'
          ),
        kind: z
          .enum(['standalone', 'value'])
          .optional()
          .describe('Filter constraints by kind. Valid when constraints is among the requested sections.'),
      },
      annotations: {
        title: 'Get dbschema-kit Catalog',
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ cwd, section, sections, name, kind }) => {
      const projectCwd = resolve(cwd);
      const { selected, isAuthoringPreset } = resolveDbschemaSections(section, sections);
      const sectionLabel = isAuthoringPreset
        ? `authoring (${selected?.join(', ')})`
        : selected
          ? selected.join(', ')
          : 'all';

      try {
        await access(join(projectCwd, 'node_modules', '@restforgejs', 'platform'));
      } catch {
        return {
          content: [
            {
              type: 'text',
              text: `Precondition not met: the RESTForge package is not installed in this project.

Project path: ${projectCwd}
Expected location: node_modules/@restforgejs/platform
Requested section(s): ${sectionLabel}

For the assistant:
- Suggest installing @restforgejs/platform in the project first, then retry. Do not mention internal tool names.`,
            },
          ],
          isError: false,
        };
      }

      if (kind !== undefined && (!selected || !selected.includes('constraints'))) {
        return {
          content: [
            {
              type: 'text',
              text: `Invalid filter combination: 'kind' requires 'constraints' in section/sections (requested: ${sectionLabel}).`,
            },
          ],
          isError: true,
        };
      }

      if (
        name !== undefined &&
        (!selected || !selected.some((sec) => DBSCHEMA_ARRAY_SECTIONS.has(sec)))
      ) {
        return {
          content: [
            {
              type: 'text',
              text: `Invalid filter combination: 'name' requires at least one array section (defineModelOptions, fieldTypes, constraints, relationTypes, referentialActions, checkOperations, dialectSupport). Requested: ${sectionLabel}.`,
            },
          ],
          isError: true,
        };
      }

      // Forward directly to CLI `--section` when exactly one raw section is requested;
      // otherwise fetch once and slice in memory so multi-section / preset requests run in one subprocess.
      const singleCliSection =
        !isAuthoringPreset && selected && selected.length === 1 ? selected[0] : undefined;

      const cliArgs = ['restforge', 'catalog', 'dbschema'];
      if (singleCliSection !== undefined) {
        cliArgs.push(`--section=${singleCliSection}`);
        if (name !== undefined) cliArgs.push(`--name=${name}`);
        if (kind !== undefined) cliArgs.push(`--kind=${kind}`);
      }

      const result = await execProcess('npx', cliArgs, {
        cwd: projectCwd,
        timeout: 15_000,
        env: { NODE_ENV: 'production' },
        stripFinalNewline: true,
      });

      if (!result.success) {
        return {
          content: [
            {
              type: 'text',
              text: `Failed to retrieve the dbschema-kit catalog.

Project path: ${projectCwd}
Section filter: ${sectionLabel}
Command: ${result.command}
Exit code: ${result.exitCode}

--- CLI output ---
stdout:
${result.stdout}

stderr:
${result.stderr}
--- end CLI output ---

For the assistant:
- Relay the failure in plain language (check package version or filter arguments) without pasting raw CLI output or internal tool names.`,
            },
          ],
          isError: true,
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(result.stdout);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [
            {
              type: 'text',
              text: `Failed to parse dbschema-kit catalog JSON (${msg}).`,
            },
          ],
          isError: true,
        };
      }

      const root = (parsed ?? {}) as Record<string, unknown>;
      const filtered = singleCliSection
        ? root
        : filterDbschemaCatalog(root, { section, sections, name, kind });
      const sourceLabel = typeof root.source === 'string' ? root.source : 'dbschema-catalog';
      const compactJson = JSON.stringify(filtered);

      return {
        content: [
          {
            type: 'text',
            text: `dbschema-kit catalog retrieved (${sourceLabel}, section(s): ${sectionLabel}).

--- dbschema-kit Catalog (JSON) ---
${compactJson}
--- end dbschema-kit Catalog (JSON) ---

For the assistant:
- Use only options and syntax present in this JSON; do not invent syntax or read offline catalog mirrors.
- New table next step: write schema/<table>.js directly with the file tools (never schema-init unless the user explicitly asked for a draft skeleton), then validate with schema-validate.
- Match the user's language; summarise rather than pasting raw JSON unless asked; do not mention internal tool names.`,
          },
        ],
      };
    }
  );
}
