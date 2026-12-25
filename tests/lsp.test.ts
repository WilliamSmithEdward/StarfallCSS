import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  createStarfallLspServer,
  encodeLspMessage,
  LspMessageParser,
  type JsonRpcNotification,
  type LspCompletionItem,
  type LspDiagnostic,
  type LspHover,
  type LspLocation,
  type LspTextEdit,
} from '../src/lsp/server.js';

describe('Issue #100: StarfallCSS Language Server (LSP) and VS Code extension', () => {
  it('encodes and decodes chunked JSON-RPC Content-Length frames cleanly', () => {
    const parser = new LspMessageParser();
    const frame1 = encodeLspMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    const frame2 = encodeLspMessage({ jsonrpc: '2.0', method: 'initialized', params: {} });
    const combined = Buffer.concat([frame1, frame2]);

    // Split mid-frame to test incremental buffering
    const partA = combined.subarray(0, 15);
    const partB = combined.subarray(15);
    expect(parser.push(partA)).toEqual([]);
    const parsed = parser.push(partB);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].method).toBe('initialize');
    expect(parsed[1].method).toBe('initialized');
  });

  it('provides diagnostics, autocomplete, hover, go-to-definition, and formatting for .sf.css and data-sf', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-lsp-100-'));
    try {
      const sfPath = path.join(tmp, 'styles.sf.css');
      const sfText = `@theme {
  $color.brand: #4f46e5;
}

@macro focus-ring($width: 2px) {
  outline: $width solid $color.brand;
}

@template xl-btn {
  padding: $space.4;
  color: $color.brand;

  @slot icon {
    width: 16px;
  }

  @variant primary {
    background: $color.brand;
  }

  @state disabled {
    opacity: 0.5;
  }

  &:focus-visible {
    @include focus-ring(2px);
  }
}

@template xl-bar {
  & .btn-wrap {
    @use xl-btn;
  }
}
`;
      const htmlPath = path.join(tmp, 'app.html');
      const htmlText = `<button data-sf="xl-btn primary"><span data-sf="@icon"></span></button>
<div data-sf="xl-btn bad-token"></div>
`;
      fs.writeFileSync(sfPath, sfText, 'utf8');
      fs.writeFileSync(htmlPath, htmlText, 'utf8');

      const sfUri = pathToFileURL(sfPath).href;
      const htmlUri = pathToFileURL(htmlPath).href;
      const notifications: JsonRpcNotification[] = [];
      const server = createStarfallLspServer(tmp, {
        onNotification: (n) => notifications.push(n),
      });

      // 1. Initialize
      const initRes = server.handleMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {},
      });
      expect(initRes?.result).toBeTruthy();
      expect(server.isInitialized()).toBe(true);

      // 2. Open both documents and verify live diagnostics
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: {
          textDocument: { uri: sfUri, languageId: 'starfall-css', version: 1, text: sfText },
        },
      });
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: { textDocument: { uri: htmlUri, languageId: 'html', version: 1, text: htmlText } },
      });

      const htmlDiagNotif = notifications.find(
        (n) =>
          n.method === 'textDocument/publishDiagnostics' &&
          (n.params as { uri: string }).uri === htmlUri
      );
      expect(htmlDiagNotif).toBeTruthy();
      const htmlDiags = (htmlDiagNotif!.params as { diagnostics: LspDiagnostic[] }).diagnostics;
      expect(htmlDiags.some((d) => d.message.includes('bad-token'))).toBe(true);

      // 3. Autocomplete inside HTML `data-sf="xl-btn ..."` suggests template variants, slots, and states
      const htmlCompRes = server.handleMessage({
        jsonrpc: '2.0',
        id: 2,
        method: 'textDocument/completion',
        params: { textDocument: { uri: htmlUri }, position: { line: 0, character: 24 } },
      });
      const htmlItems = (htmlCompRes?.result as { items: LspCompletionItem[] }).items;
      expect(htmlItems.some((i) => i.label === 'primary')).toBe(true);
      expect(htmlItems.some((i) => i.label === '@icon')).toBe(true);
      expect(htmlItems.some((i) => i.label === 'disabled:')).toBe(true);

      // 4. Autocomplete inside `.sf.css` for `@use `, `@include `, and `$` tokens
      const sfUseComp = server.handleMessage({
        jsonrpc: '2.0',
        id: 3,
        method: 'textDocument/completion',
        params: { textDocument: { uri: sfUri }, position: { line: 31, character: 12 } },
      });
      expect(
        (sfUseComp?.result as { items: LspCompletionItem[] }).items.some(
          (i) => i.label === 'xl-btn'
        )
      ).toBe(true);

      const sfTokenComp = server.handleMessage({
        jsonrpc: '2.0',
        id: 4,
        method: 'textDocument/completion',
        params: { textDocument: { uri: sfUri }, position: { line: 10, character: 15 } },
      });
      expect(
        (sfTokenComp?.result as { items: LspCompletionItem[] }).items.some(
          (i) => i.label === '$color.brand'
        )
      ).toBe(true);

      // 5. Hover in `.sf.css` ($color.brand) and HTML (`xl-btn`)
      const sfHover = server.handleMessage({
        jsonrpc: '2.0',
        id: 5,
        method: 'textDocument/hover',
        params: { textDocument: { uri: sfUri }, position: { line: 10, character: 15 } },
      });
      expect((sfHover?.result as LspHover | null)?.contents.value).toContain('--sf-color-brand');

      const htmlHover = server.handleMessage({
        jsonrpc: '2.0',
        id: 6,
        method: 'textDocument/hover',
        params: { textDocument: { uri: htmlUri }, position: { line: 0, character: 20 } },
      });
      expect((htmlHover?.result as LspHover | null)?.contents.value).toContain('sf.templates');

      // 6. Go-to-definition from HTML `data-sf="xl-btn primary"`, `@icon`, `.sf.css` `@use`, `@include`, and `$color.brand`
      const htmlDefTpl = server.handleMessage({
        jsonrpc: '2.0',
        id: 7,
        method: 'textDocument/definition',
        params: { textDocument: { uri: htmlUri }, position: { line: 0, character: 20 } },
      })?.result as LspLocation | null;
      expect(htmlDefTpl?.uri).toBe(sfUri);
      expect(htmlDefTpl?.range.start.line).toBe(8); // 0-based line 8 = line 9 `@template xl-btn`

      const htmlDefVar = server.handleMessage({
        jsonrpc: '2.0',
        id: 8,
        method: 'textDocument/definition',
        params: { textDocument: { uri: htmlUri }, position: { line: 0, character: 26 } },
      })?.result as LspLocation | null;
      expect(htmlDefVar?.uri).toBe(sfUri);
      expect(htmlDefVar?.range.start.line).toBe(16); // line 17 `@variant primary`

      const sfDefMacro = server.handleMessage({
        jsonrpc: '2.0',
        id: 9,
        method: 'textDocument/definition',
        params: { textDocument: { uri: sfUri }, position: { line: 25, character: 17 } },
      })?.result as LspLocation | null;
      expect(sfDefMacro?.uri).toBe(sfUri);
      expect(sfDefMacro?.range.start.line).toBe(4); // line 5 `@macro focus-ring`

      const sfDefToken = server.handleMessage({
        jsonrpc: '2.0',
        id: 10,
        method: 'textDocument/definition',
        params: { textDocument: { uri: sfUri }, position: { line: 10, character: 15 } },
      })?.result as LspLocation | null;
      expect(sfDefToken?.uri).toBe(sfUri);
      expect(sfDefToken?.range.start.line).toBe(1); // line 2 `$color.brand`

      // 7. Formatting wired directly to `formatStarfall`
      const messySf = '@template messy{color:#ABCDEF;padding:$space.4;}\n';
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didChange',
        params: { textDocument: { uri: sfUri, version: 2 }, contentChanges: [{ text: messySf }] },
      });
      const edits = server.handleMessage({
        jsonrpc: '2.0',
        id: 11,
        method: 'textDocument/formatting',
        params: { textDocument: { uri: sfUri } },
      })?.result as LspTextEdit[];
      expect(edits).toHaveLength(1);
      expect(edits[0].newText).toBe(
        '@template messy {\n  color: #abcdef;\n  padding: $space.4;\n}\n'
      );

      // Shutdown cleanly
      server.handleMessage({ jsonrpc: '2.0', id: 12, method: 'shutdown', params: {} });
      expect(server.isShutdown()).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('ships valid VS Code extension manifest, language configuration, and TextMate grammar', () => {
    const extRoot = path.resolve(process.cwd(), 'editors/vscode');
    const pkg = JSON.parse(fs.readFileSync(path.join(extRoot, 'package.json'), 'utf8'));
    const langCfg = JSON.parse(
      fs.readFileSync(path.join(extRoot, 'language-configuration.json'), 'utf8')
    );
    const grammar = JSON.parse(
      fs.readFileSync(path.join(extRoot, 'syntaxes/starfall.tmLanguage.json'), 'utf8')
    );

    expect(pkg.main).toBe('./extension.cjs');
    expect(pkg.contributes.languages[0].extensions).toEqual(['.sf.css', '.sf']);
    expect(langCfg.comments.lineComment).toBe('//');
    expect(grammar.scopeName).toBe('source.css.starfall');
    expect(fs.existsSync(path.join(extRoot, 'extension.cjs'))).toBe(true);
  });
});
