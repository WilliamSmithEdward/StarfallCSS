'use strict';

const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

const SUPPORTED_LANGUAGES = [
  'starfall-css',
  'html',
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
  'vue',
  'svelte',
  'twig',
  'php',
];

function encodeFrame(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'utf8');
  return Buffer.concat([header, body]);
}

function resolveServerSpawn(workspaceRoot, configuredCommand, attribute) {
  const args = ['lsp', '--root', workspaceRoot, '--attr', attribute];
  if (configuredCommand && configuredCommand.trim()) {
    return { command: configuredCommand.trim(), args };
  }

  const localCli = path.join(workspaceRoot, 'dist-lib', 'integrations', 'cli.js');
  if (fs.existsSync(localCli)) {
    return { command: process.execPath, args: [localCli, ...args] };
  }

  const nodeModulesCli = path.join(
    workspaceRoot,
    'node_modules',
    'starfallcss',
    'dist-lib',
    'integrations',
    'cli.js'
  );
  if (fs.existsSync(nodeModulesCli)) {
    return { command: process.execPath, args: [nodeModulesCli, ...args] };
  }

  return {
    command: process.platform === 'win32' ? 'npx.cmd' : 'npx',
    args: ['--no-install', 'starfall', ...args],
  };
}

class StarfallLspClient {
  constructor(workspaceRoot, configuredCommand, attribute, diagnostics) {
    this.workspaceRoot = workspaceRoot;
    this.diagnostics = diagnostics;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = Buffer.alloc(0);

    const spec = resolveServerSpawn(workspaceRoot, configuredCommand, attribute);
    this.child = cp.spawn(spec.command, spec.args, {
      cwd: workspaceRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.child.stdout.on('data', (chunk) => this.onStdout(chunk));
    this.child.on('exit', () => {
      for (const entry of this.pending.values()) {
        entry.reject(new Error('StarfallCSS LSP process exited.'));
      }
      this.pending.clear();
    });
  }

  onStdout(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const sep = this.buffer.indexOf('\r\n\r\n');
      if (sep === -1) break;
      const header = this.buffer.subarray(0, sep).toString('ascii');
      const lenMatch = /Content-Length:\s*(\d+)/i.exec(header);
      if (!lenMatch) {
        this.buffer = this.buffer.subarray(sep + 4);
        continue;
      }
      const len = Number.parseInt(lenMatch[1], 10);
      const bodyStart = sep + 4;
      if (this.buffer.length < bodyStart + len) break;
      const raw = this.buffer.subarray(bodyStart, bodyStart + len).toString('utf8');
      this.buffer = this.buffer.subarray(bodyStart + len);
      try {
        this.handleMessage(JSON.parse(raw));
      } catch {
        // Ignore malformed frame
      }
    }
  }

  handleMessage(msg) {
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || 'LSP error'));
      else resolve(msg.result);
      return;
    }

    if (msg.method === 'textDocument/publishDiagnostics' && msg.params) {
      const uri = vscode.Uri.parse(msg.params.uri);
      const diags = (msg.params.diagnostics || []).map((d) => {
        const range = new vscode.Range(
          new vscode.Position(d.range.start.line, d.range.start.character),
          new vscode.Position(d.range.end.line, d.range.end.character)
        );
        const severity =
          d.severity === 1 ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
        const item = new vscode.Diagnostic(range, d.message, severity);
        item.source = 'starfallcss';
        if (d.code) item.code = d.code;
        return item;
      });
      this.diagnostics.set(uri, diags);
    }
  }

  request(method, params) {
    const id = this.nextId++;
    const frame = encodeFrame({ jsonrpc: '2.0', id, method, params });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(frame);
    });
  }

  notify(method, params) {
    const frame = encodeFrame({ jsonrpc: '2.0', method, params });
    this.child.stdin.write(frame);
  }

  async initialize() {
    await this.request('initialize', {
      processId: process.pid,
      rootUri: vscode.Uri.file(this.workspaceRoot).toString(),
      capabilities: {},
    });
    this.notify('initialized', {});
  }

  async dispose() {
    try {
      await this.request('shutdown', {});
      this.notify('exit', {});
    } catch {
      // Ignore shutdown error if already exited
    }
    this.child.kill();
  }
}

let activeClient = null;

async function activate(context) {
  const cfg = vscode.workspace.getConfiguration('starfallcss');
  if (!cfg.get('enable', true)) return;

  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  if (!folder) return;

  const diagnostics = vscode.languages.createDiagnosticCollection('starfallcss');
  context.subscriptions.push(diagnostics);

  const client = new StarfallLspClient(
    folder.uri.fsPath,
    cfg.get('serverCommand', ''),
    cfg.get('attribute', 'data-sf'),
    diagnostics
  );
  activeClient = client;
  await client.initialize();

  const syncOpen = (doc) => {
    if (!SUPPORTED_LANGUAGES.includes(doc.languageId)) return;
    client.notify('textDocument/didOpen', {
      textDocument: {
        uri: doc.uri.toString(),
        languageId: doc.languageId,
        version: doc.version,
        text: doc.getText(),
      },
    });
  };

  vscode.workspace.textDocuments.forEach(syncOpen);

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(syncOpen),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (!SUPPORTED_LANGUAGES.includes(e.document.languageId)) return;
      client.notify('textDocument/didChange', {
        textDocument: { uri: e.document.uri.toString(), version: e.document.version },
        contentChanges: [{ text: e.document.getText() }],
      });
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (!SUPPORTED_LANGUAGES.includes(doc.languageId)) return;
      client.notify('textDocument/didSave', {
        textDocument: { uri: doc.uri.toString() },
        text: doc.getText(),
      });
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      if (!SUPPORTED_LANGUAGES.includes(doc.languageId)) return;
      client.notify('textDocument/didClose', {
        textDocument: { uri: doc.uri.toString() },
      });
    })
  );

  const selector = SUPPORTED_LANGUAGES.map((language) => ({ scheme: 'file', language }));

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      selector,
      {
        async provideCompletionItems(document, position) {
          const res = await client.request('textDocument/completion', {
            textDocument: { uri: document.uri.toString() },
            position: { line: position.line, character: position.character },
          });
          const list = (res && res.items) || [];
          return list.map((item) => {
            const ci = new vscode.CompletionItem(
              item.label,
              item.kind || vscode.CompletionItemKind.Text
            );
            if (item.detail) ci.detail = item.detail;
            if (item.documentation)
              ci.documentation = new vscode.MarkdownString(item.documentation);
            return ci;
          });
        },
      },
      '@',
      '$',
      ':',
      '-',
      ' ',
      '"',
      "'"
    ),
    vscode.languages.registerHoverProvider(selector, {
      async provideHover(document, position) {
        const res = await client.request('textDocument/hover', {
          textDocument: { uri: document.uri.toString() },
          position: { line: position.line, character: position.character },
        });
        if (!res || !res.contents) return null;
        return new vscode.Hover(new vscode.MarkdownString(res.contents.value));
      },
    }),
    vscode.languages.registerDefinitionProvider(selector, {
      async provideDefinition(document, position) {
        const res = await client.request('textDocument/definition', {
          textDocument: { uri: document.uri.toString() },
          position: { line: position.line, character: position.character },
        });
        if (!res || !res.uri) return null;
        const range = new vscode.Range(
          new vscode.Position(res.range.start.line, res.range.start.character),
          new vscode.Position(res.range.end.line, res.range.end.character)
        );
        return new vscode.Location(vscode.Uri.parse(res.uri), range);
      },
    }),
    vscode.languages.registerDocumentFormattingEditProvider(
      { scheme: 'file', language: 'starfall-css' },
      {
        async provideDocumentFormattingEdits(document) {
          const edits = await client.request('textDocument/formatting', {
            textDocument: { uri: document.uri.toString() },
          });
          return (edits || []).map(
            (e) =>
              new vscode.TextEdit(
                new vscode.Range(
                  new vscode.Position(e.range.start.line, e.range.start.character),
                  new vscode.Position(e.range.end.line, e.range.end.character)
                ),
                e.newText
              )
          );
        },
      }
    )
  );
}

async function deactivate() {
  if (activeClient) {
    await activeClient.dispose();
    activeClient = null;
  }
}

module.exports = { activate, deactivate };
