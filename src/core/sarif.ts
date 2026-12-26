import type { StarfallDiagnostic } from './types.js';

export interface SarifRunOptions {
  toolName?: string;
  toolVersion?: string;
  informationUri?: string;
}

export interface SarifLog {
  $schema: string;
  version: '2.1.0';
  runs: Array<{
    tool: {
      driver: {
        name: string;
        version: string;
        informationUri: string;
        rules: Array<{
          id: string;
          shortDescription: { text: string };
          defaultConfiguration: { level: 'error' | 'warning' | 'note' };
        }>;
      };
    };
    results: Array<{
      ruleId: string;
      level: 'error' | 'warning' | 'note';
      message: { text: string };
      locations?: Array<{
        physicalLocation: {
          artifactLocation: { uri: string };
          region?: { startLine: number; startColumn?: number };
        };
      }>;
    }>;
  }>;
}

/**
 * Formats StarfallCSS diagnostics as a valid SARIF v2.1.0 JSON report (`--sarif`, `#118.7`)
 * compatible with GitHub Code Scanning and PR inline annotations.
 */
export function formatDiagnosticsAsSarif(
  diagnostics: ReadonlyArray<StarfallDiagnostic>,
  options: SarifRunOptions = {}
): SarifLog {
  const toolName = options.toolName ?? 'StarfallCSS';
  const toolVersion = options.toolVersion ?? '1.7.0';
  const informationUri =
    options.informationUri ?? 'https://github.com/WilliamSmithEdward/StarfallCSS';

  const ruleMap = new Map<
    string,
    { id: string; level: 'error' | 'warning' | 'note'; description: string }
  >();

  const results: SarifLog['runs'][0]['results'] = [];

  for (const diag of diagnostics) {
    const ruleId = diag.code ?? 'SF_DIAGNOSTIC';
    const level: 'error' | 'warning' = diag.level === 'error' ? 'error' : 'warning';

    if (!ruleMap.has(ruleId)) {
      ruleMap.set(ruleId, {
        id: ruleId,
        level,
        description: `StarfallCSS diagnostic rule ${ruleId}`,
      });
    }

    const entry: SarifLog['runs'][0]['results'][0] = {
      ruleId,
      level,
      message: {
        text: diag.suggestion
          ? `${diag.message} (Suggested fix: ${diag.suggestion})`
          : diag.message,
      },
    };

    if (diag.file) {
      const uri = diag.file.replace(/\\/g, '/').replace(/^\.\//, '');
      entry.locations = [
        {
          physicalLocation: {
            artifactLocation: { uri },
            ...(diag.line && diag.line > 0
              ? {
                  region: {
                    startLine: diag.line,
                    ...(diag.column && diag.column > 0 ? { startColumn: diag.column } : {}),
                  },
                }
              : {}),
          },
        },
      ];
    }

    results.push(entry);
  }

  const rules = [...ruleMap.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((r) => ({
      id: r.id,
      shortDescription: { text: r.description },
      defaultConfiguration: { level: r.level },
    }));

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: toolName,
            version: toolVersion,
            informationUri,
            rules,
          },
        },
        results,
      },
    ],
  };
}
