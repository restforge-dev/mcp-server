import { z } from 'zod';
import { access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { execProcess } from '../../lib/exec.js';
import {
  QUERY_DECLARATIVE_SECTIONS,
  filterQueryDeclarativeCatalog,
} from '../../lib/catalog-filter.js';

export function registerCodegenGetQueryDeclarativeCatalog(server: McpServer): void {
  server.registerTool(
    'codegen_get_query_declarative_catalog',
    {
      title: 'Get Query Declarative Catalog',
      description: `Get the authoritative JSON catalog of the RDF query declarative spec (5 query properties, 7 endpoint resolution rules, \`file:\` reference convention with database-specific placeholders) used by \`datatablesQuery\`, \`viewQuery\`, \`viewName\`, \`exportQuery\`, and \`masterDetail.detailConfig.detailQuery\`.

USE WHEN:
- Before adding or editing a query property in payload/<name>.json, or writing a custom \`file:query/*.sql\` reference
- The user asks how endpoints resolve queries ("query apa yang dipakai untuk /datatables", "beda viewQuery dan viewName")
- The user asks about placeholders per database (PostgreSQL \`$1\`, MySQL \`?\`, Oracle \`:1\`) or the \`detailQuery\` of a master-detail read

DO NOT USE FOR:
- Validating payload files -> 'codegen_validate_payload'
- Generating or syncing a payload -> 'codegen_generate_payload' / 'codegen_sync_payload' (the base \`datatablesQuery\` is already emitted as a \`file:\` reference)
- Adding JOIN columns from a referenced table -> 'codegen_sync_payload' with expandFk
- Field validation rules -> 'codegen_get_field_validation_catalog'
- Auto SQL conversion, subquery wrapping, or full masterDetail structure -> use documentationUrl in the response

NOTES:
- Filter with section/sections or property (e.g. "datatablesQuery") to retrieve only the needed slice.`,
      inputSchema: {
        cwd: z
          .string()
          .min(1)
          .describe('Absolute path of the project folder (must contain node_modules/@restforgejs/platform)'),
        section: z
          .enum(QUERY_DECLARATIVE_SECTIONS)
          .optional()
          .describe('Filter to one section: queryProperties, endpointResolution, or fileReferenceConvention.'),
        sections: z
          .array(z.enum(QUERY_DECLARATIVE_SECTIONS))
          .min(1)
          .optional()
          .describe('Filter to multiple sections in one call.'),
        property: z
          .string()
          .min(1)
          .optional()
          .describe('Filter queryProperties by exact property name or nestedPath (e.g. "datatablesQuery", "detailQuery").'),
      },
      annotations: {
        title: 'Get Query Declarative Catalog',
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ cwd, section, sections, property }) => {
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
        ['restforge', 'catalog', 'query-declarative'],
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
              text: `Failed to retrieve the query declarative catalog.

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
- Relay that the query declarative catalog could not be retrieved without pasting raw CLI output or internal tool names.`,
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
              text: `Failed to parse query declarative catalog JSON (${msg}).`,
            },
          ],
          isError: true,
        };
      }

      const root = (parsed ?? {}) as Record<string, unknown>;
      const filtered = filterQueryDeclarativeCatalog(root, { section, sections, property });
      const sourceLabel = typeof root.source === 'string' ? root.source : 'query-declarative-catalog';
      const filterDesc = [
        section || sections?.length
          ? `sections=${[...(section ? [section] : []), ...(sections ?? [])].join(',')}`
          : null,
        property ? `property=${property}` : null,
      ]
        .filter(Boolean)
        .join('; ') || 'all';
      const compactJson = JSON.stringify(filtered);

      return {
        content: [
          {
            type: 'text',
            text: `Query declarative catalog retrieved (${sourceLabel}, filter: ${filterDesc}).

--- Query Declarative Catalog (JSON) ---
${compactJson}
--- end Query Declarative Catalog (JSON) ---

For the assistant:
- Key rules: \`viewName\` never takes \`file:\`; file-mode SQL placeholders are not auto-converted (use native \`$1\` / \`?\` / \`:1\`); list every JOIN column you want exposed/searchable in \`fieldName\`, and validate SELECT SQL before pasting it.
- Match the user's language; summarise rather than dumping JSON; do not mention internal tool names.`,
          },
        ],
      };
    }
  );
}
