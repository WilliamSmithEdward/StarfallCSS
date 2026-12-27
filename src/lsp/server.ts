import path from 'node:path';
import { loadStarfallConfig } from '../integrations/config.js';
import { isStarfallTemplateFile } from '../integrations/fs-scan.js';
import { getStarfallPackageVersion } from '../integrations/version.js';
import { computeLspDiagnostics } from './diagnostics.js';
import {
  computeLspCompletions,
  computeLspDefinition,
  computeLspFormatting,
  computeLspHover,
} from './features.js';
import {
  buildLspWorkspaceIndex,
  type LspServerContext,
  type OpenDocument,
  type WorkspaceIndex,
} from './indexer.js';
import {
  encodeLspMessage,
  LspMessageParser,
  uriToFsPath,
  type JsonRpcNotification,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type LspCompletionItem,
  type LspDiagnostic,
  type LspHover,
  type LspLocation,
  type LspPosition,
  type LspRange,
  type LspTextEdit,
} from './protocol.js';

export { encodeLspMessage, LspMessageParser };
export type {
  JsonRpcNotification,
  JsonRpcRequest,
  JsonRpcResponse,
  LspCompletionItem,
  LspDiagnostic,
  LspHover,
  LspLocation,
  LspPosition,
  LspRange,
  LspTextEdit,
};

export interface StarfallLspServerOptions {
  /** Override HTML attribute name (defaults to config or `'data-sf'`). */
  attribute?: string;
  /** Callback invoked whenever the server emits a JSON-RPC notification (e.g. `publishDiagnostics`). */
  onNotification?: (notification: JsonRpcNotification) => void;
}

/**
 * Lightweight, zero-dependency StarfallCSS Language Server (LSP 3.17 JSON-RPC 2.0).
 * Provides live diagnostics, autocomplete, hover documentation, go-to-definition,
 * and `starfall format` formatting for `.sf.css`/`.sf` and HTML/TS/JS/JSX/TSX `data-sf`.
 */
export class StarfallLspServer {
  private readonly rootDir: string;
  private readonly options: StarfallLspServerOptions;
  private readonly documents = new Map<string, OpenDocument>();
  private initialized = false;
  private shutdownRequested = false;

  constructor(rootDir: string, options: StarfallLspServerOptions = {}) {
    this.rootDir = path.resolve(rootDir);
    this.options = options;
  }

  private getConfig() {
    try {
      return loadStarfallConfig(this.rootDir).config;
    } catch {
      return {};
    }
  }

  private getAttribute(): string {
    return this.options.attribute ?? this.getConfig().attribute ?? 'data-sf';
  }

  private getContext(): LspServerContext {
    return {
      rootDir: this.rootDir,
      documents: this.documents,
      getConfig: () => this.getConfig(),
      getAttribute: () => this.getAttribute(),
      buildWorkspaceIndex: () => this.buildWorkspaceIndex(),
    };
  }

  private buildWorkspaceIndex(): WorkspaceIndex {
    return buildLspWorkspaceIndex({
      rootDir: this.rootDir,
      documents: this.documents,
      getConfig: () => this.getConfig(),
      getAttribute: () => this.getAttribute(),
    });
  }

  private emitNotification(method: string, params: unknown): void {
    this.options.onNotification?.({ jsonrpc: '2.0', method, params });
  }

  public computeDiagnostics(uri: string): LspDiagnostic[] {
    return computeLspDiagnostics(this.getContext(), uri);
  }

  private computeCompletions(uri: string, pos: LspPosition): LspCompletionItem[] {
    return computeLspCompletions(this.getContext(), uri, pos);
  }

  private computeHover(uri: string, pos: LspPosition): LspHover | null {
    return computeLspHover(this.getContext(), uri, pos);
  }

  private computeDefinition(uri: string, pos: LspPosition): LspLocation | null {
    return computeLspDefinition(this.getContext(), uri, pos);
  }

  private computeFormatting(uri: string): LspTextEdit[] {
    return computeLspFormatting(this.getContext(), uri);
  }

  private publishDocumentDiagnostics(uri: string): void {
    const diagnostics = this.computeDiagnostics(uri);
    this.emitNotification('textDocument/publishDiagnostics', { uri, diagnostics });
    // When a `.sf.css` / `.sf` buffer changes, refresh diagnostics for all other open buffers too
    const changedDoc = this.documents.get(uri);
    if (changedDoc && isStarfallTemplateFile(changedDoc.filePath)) {
      for (const otherUri of this.documents.keys()) {
        if (otherUri === uri) continue;
        const otherDiags = this.computeDiagnostics(otherUri);
        this.emitNotification('textDocument/publishDiagnostics', {
          uri: otherUri,
          diagnostics: otherDiags,
        });
      }
    }
  }

  /**
   * Handles a single incoming JSON-RPC 2.0 request or notification and returns
   * a response for requests (or `null` for notifications).
   */
  public handleMessage(msg: JsonRpcRequest): JsonRpcResponse | null {
    const { id, method, params = {} } = msg;
    const isRequest = id !== undefined;
    const reply = (result: unknown): JsonRpcResponse | null =>
      isRequest ? { jsonrpc: '2.0', id: id ?? null, result } : null;

    switch (method) {
      case 'initialize':
        this.initialized = true;
        return reply({
          capabilities: {
            textDocumentSync: 1,
            completionProvider: {
              triggerCharacters: ['@', '$', ':', '-', ' ', '"', "'"],
            },
            hoverProvider: true,
            definitionProvider: true,
            documentFormattingProvider: true,
          },
          serverInfo: {
            name: 'starfallcss-lsp',
            version: getStarfallPackageVersion(),
          },
        });
      case 'initialized':
        return null;
      case 'shutdown':
        this.shutdownRequested = true;
        return reply(null);
      case 'exit':
        return null;
      case 'textDocument/didOpen': {
        const td = params.textDocument as
          { uri: string; languageId?: string; version?: number; text: string } | undefined;
        if (td?.uri) {
          this.documents.set(td.uri, {
            uri: td.uri,
            filePath: uriToFsPath(td.uri),
            languageId: td.languageId ?? '',
            version: td.version ?? 1,
            text: td.text ?? '',
          });
          this.publishDocumentDiagnostics(td.uri);
        }
        return null;
      }
      case 'textDocument/didChange': {
        const td = params.textDocument as { uri: string; version?: number } | undefined;
        const changes = params.contentChanges as Array<{ text: string }> | undefined;
        if (td?.uri && changes && changes.length > 0) {
          const existing = this.documents.get(td.uri);
          const nextText = changes[changes.length - 1].text;
          if (existing) {
            existing.text = nextText;
            existing.version = td.version ?? existing.version + 1;
          } else {
            this.documents.set(td.uri, {
              uri: td.uri,
              filePath: uriToFsPath(td.uri),
              languageId: '',
              version: td.version ?? 1,
              text: nextText,
            });
          }
          this.publishDocumentDiagnostics(td.uri);
        }
        return null;
      }
      case 'textDocument/didSave': {
        const td = params.textDocument as { uri: string } | undefined;
        if (td?.uri) {
          if (typeof params.text === 'string' && this.documents.has(td.uri)) {
            this.documents.get(td.uri)!.text = params.text;
          }
          this.publishDocumentDiagnostics(td.uri);
        }
        return null;
      }
      case 'textDocument/didClose': {
        const td = params.textDocument as { uri: string } | undefined;
        if (td?.uri) {
          this.documents.delete(td.uri);
          this.emitNotification('textDocument/publishDiagnostics', {
            uri: td.uri,
            diagnostics: [],
          });
        }
        return null;
      }
      case 'textDocument/completion': {
        const td = params.textDocument as { uri: string } | undefined;
        const pos = params.position as LspPosition | undefined;
        const items = td?.uri && pos ? this.computeCompletions(td.uri, pos) : [];
        return reply({ isIncomplete: false, items });
      }
      case 'textDocument/hover': {
        const td = params.textDocument as { uri: string } | undefined;
        const pos = params.position as LspPosition | undefined;
        return reply(td?.uri && pos ? this.computeHover(td.uri, pos) : null);
      }
      case 'textDocument/definition': {
        const td = params.textDocument as { uri: string } | undefined;
        const pos = params.position as LspPosition | undefined;
        return reply(td?.uri && pos ? this.computeDefinition(td.uri, pos) : null);
      }
      case 'textDocument/formatting': {
        const td = params.textDocument as { uri: string } | undefined;
        return reply(td?.uri ? this.computeFormatting(td.uri) : []);
      }
      default:
        if (!isRequest) return null;
        return {
          jsonrpc: '2.0',
          id: id ?? null,
          error: { code: -32601, message: `Method not found: ${method}` },
        };
    }
  }

  public isInitialized(): boolean {
    return this.initialized;
  }

  public isShutdown(): boolean {
    return this.shutdownRequested;
  }
}

export function createStarfallLspServer(
  rootDir: string = process.cwd(),
  options: StarfallLspServerOptions = {}
): StarfallLspServer {
  return new StarfallLspServer(rootDir, options);
}

export function startStarfallLspServer(
  rootDir: string = process.cwd(),
  options: Omit<StarfallLspServerOptions, 'onNotification'> = {}
): StarfallLspServer {
  const writeFrame = (payload: unknown) => {
    process.stdout.write(encodeLspMessage(payload));
  };

  const server = createStarfallLspServer(rootDir, {
    ...options,
    onNotification: writeFrame,
  });

  const parser = new LspMessageParser();
  process.stdin.on('data', (chunk: Buffer | string) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    for (const msg of parser.push(buf)) {
      if (msg.method === 'exit') {
        process.exit(server.isShutdown() ? 0 : 1);
      }
      const response = server.handleMessage(msg);
      if (response) {
        writeFrame(response);
      }
    }
  });

  process.stdin.resume();
  return server;
}
