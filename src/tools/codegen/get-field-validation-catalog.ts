import { z } from 'zod';
import { access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { execProcess } from '../../lib/exec.js';
import {
  FIELD_VALIDATION_SECTIONS,
  filterFieldValidationCatalog,
} from '../../lib/catalog-filter.js';

export function registerCodegenGetFieldValidationCatalog(server: McpServer): void {
  server.registerTool(
    'codegen_get_field_validation_catalog',
    {
      title: 'Get Field Validation Catalog',
      description: `Get the authoritative JSON catalog of the RDF field validation spec (data types, constraints, format presets, audit columns convention, date/time config, message override pattern) used in payload \`fieldValidation\` arrays. This is APPLICATION-LAYER validation: it runs in the generated model code and returns HTTP 400 with a structured error before the request reaches the database.

USE WHEN:
- Before adding or editing a \`fieldValidation\` rule in payload/<name>.json: pass types=["string", ...] or section/sections to fetch only the needed slice
- The user asks which constraints, types, or format presets are valid ("constraint apa yang valid untuk tipe X", "format preset apa saja")
- The user asks about \`auditColumns\` or the \`{constraintName}Message\` override, or reports a typo-like error such as \`maxLenght\`

DO NOT USE FOR:
- Validating payload files against the database -> 'codegen_validate_payload'
- Generating or syncing a payload -> 'codegen_generate_payload' / 'codegen_sync_payload'
- Database-level constraints (NOT NULL, UNIQUE, CHECK, REFERENCES, CREATE INDEX) -> SDF (schema/<table>.js); ground with 'codegen_get_dbschema_catalog'. When DDL terms are used, ask which layer is meant.
- Config validation or the config schema -> 'setup_validate_config' / 'setup_get_config_schema'

NOTES:
- Pass types (e.g. ["string", "decimal"]) or sections (e.g. ["constraints", "formatPresets"]) to avoid loading the full catalog.
- Requires @restforgejs/platform >= 2.4.0.`,
      inputSchema: {
        cwd: z
          .string()
          .min(1)
          .describe('Absolute path of the project folder (must contain node_modules/@restforgejs/platform, version >= 2.4.0)'),
        types: z
          .array(z.string().min(1))
          .min(1)
          .optional()
          .describe(
            'Filter to specific fieldValidation data types (e.g. ["string", "decimal"]). Returns only matching types and their applicable constraints.'
          ),
        section: z
          .enum(FIELD_VALIDATION_SECTIONS)
          .optional()
          .describe('Filter to a single catalog section (types, constraints, formatPresets, auditColumns, dateTimeConfig, messageOverridePattern).'),
        sections: z
          .array(z.enum(FIELD_VALIDATION_SECTIONS))
          .min(1)
          .optional()
          .describe('Filter to multiple catalog sections in one call.'),
      },
      annotations: {
        title: 'Get Field Validation Catalog',
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ cwd, types, section, sections }) => {
      const projectCwd = resolve(cwd);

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

For the assistant:
- Suggest installing @restforgejs/platform first, then retry. Do not mention internal tool names.`,
            },
          ],
          isError: false,
        };
      }

      const result = await execProcess(
        'npx',
        ['restforge', 'catalog', 'field-validation'],
        {
          cwd: projectCwd,
          timeout: 15_000,
          env: { NODE_ENV: 'production' },
          stripFinalNewline: true,
        }
      );

      if (!result.success) {
        return {
          content: [
            {
              type: 'text',
              text: `Failed to retrieve the field validation catalog.

Project path: ${projectCwd}
Command: ${result.command}
Exit code: ${result.exitCode}

--- CLI output ---
stdout:
${result.stdout}

stderr:
${result.stderr}
--- end CLI output ---

For the assistant:
- Tell the user the field validation catalog could not be retrieved (requires @restforgejs/platform >= 2.4.0). Do not paste raw CLI output or mention internal tool names.`,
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
              text: `Failed to parse field validation catalog JSON (${msg}).`,
            },
          ],
          isError: true,
        };
      }

      const root = (parsed ?? {}) as Record<string, unknown>;
      const filtered = filterFieldValidationCatalog(root, { section, sections, types });
      const sourceLabel = typeof root.source === 'string' ? root.source : 'field-validation-catalog';
      const filterDesc = [
        section || sections?.length
          ? `sections=${[...(section ? [section] : []), ...(sections ?? [])].join(',')}`
          : null,
        types?.length ? `types=${types.join(',')}` : null,
      ]
        .filter(Boolean)
        .join('; ') || 'all';
      const compactJson = JSON.stringify(filtered);

      return {
        content: [
          {
            type: 'text',
            text: `Field validation catalog retrieved (${sourceLabel}, filter: ${filterDesc}).

--- Field Validation Catalog (JSON) ---
${compactJson}
--- end Field Validation Catalog (JSON) ---

For the assistant:
- Validate constraint spelling and scope against each type's applicableConstraints; do not read offline catalog mirrors.
- Note: trim/lowercase/uppercase normalize stored values (use pattern to reject input, or SDF checks for DB enforcement). Do not set format on date/timestamp types (uses DATEFORMAT/DATETIMEFORMAT).
- Match the user's language; summarise rather than dumping JSON; do not mention internal tool names.`,
          },
        ],
      };
    }
  );
}
