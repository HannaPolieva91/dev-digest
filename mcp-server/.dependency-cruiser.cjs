/** dependency-cruiser rules for mcp-server (onion layering). All `error`, no baseline. */
// pnpm resolves to node_modules/.pnpm/<pkg>@<v>/node_modules/<pkg>/..., so match unanchored.
const NPM_BUT_ZOD = { dependencyTypes: ['npm', 'npm-dev', 'npm-peer', 'npm-optional', 'npm-bundled', 'npm-no-pkg', 'npm-unknown'], pathNot: 'node_modules/zod/' };

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'domain-pure',
      comment:
        'core/domain is pure: it may import only zod, itself and the zod-only wire shapes in core/api-types.',
      severity: 'error',
      from: { path: '^src/core/domain/' },
      to: {
        pathNot: '^src/core/(domain/|api-types\\.ts$)',
        path: '^(src/|\\.\\./)',
      },
    },
    {
      name: 'domain-no-npm-but-zod',
      severity: 'error',
      from: { path: '^src/core/(domain/|api-types\\.ts$)' },
      to: NPM_BUT_ZOD,
    },
    {
      name: 'domain-no-node-builtins',
      comment: 'No IO in the domain / wire types.',
      severity: 'error',
      from: { path: '^src/core/(domain/|api-types\\.ts$)' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'api-types-zod-only',
      severity: 'error',
      from: { path: '^src/core/api-types\\.ts$' },
      to: { path: '^src/' },
    },
    {
      name: 'ports-inward',
      comment: 'core/ports.ts depends only on domain and api-types.',
      severity: 'error',
      from: { path: '^src/core/ports\\.ts$' },
      to: { path: '^src/', pathNot: '^src/core/(domain/|api-types\\.ts$)' },
    },
    {
      name: 'app-inward',
      comment: 'core/app imports domain, ports, api-types and itself only.',
      severity: 'error',
      from: { path: '^src/core/app/' },
      to: {
        path: '^src/',
        pathNot: '^src/core/(app/|domain/|ports\\.ts$|api-types\\.ts$)',
      },
    },
    {
      name: 'app-no-npm-but-zod',
      severity: 'error',
      from: { path: '^src/core/app/' },
      to: NPM_BUT_ZOD,
    },
    {
      name: 'core-no-outward',
      comment: 'Nothing in core imports tools, http, server, index, the MCP SDK or anything outside the package.',
      severity: 'error',
      from: { path: '^src/core/' },
      to: {
        path: [
          '^src/(tools|http|server|index|config|log)(/|\\.ts$)',
          'node_modules/@modelcontextprotocol/',
          '^\\.\\./',
        ],
      },
    },
    {
      name: 'tools-app-domain',
      comment: 'The edge (tools, server) goes through core and never touches the http adapter.',
      severity: 'error',
      from: { path: '^src/(tools/|server\\.ts$)' },
      to: { path: '^src/(http/|index\\.ts$)' },
    },
    {
      name: 'http-ports-only',
      comment: 'The adapter imports only core/ports, core/api-types and core/domain.',
      severity: 'error',
      from: { path: '^src/http/' },
      to: {
        path: '^src/',
        pathNot: '^src/(http/|core/(ports\\.ts$|api-types\\.ts$|domain/))',
      },
    },
    {
      name: 'http-no-sdk',
      severity: 'error',
      from: { path: '^src/http/' },
      to: { path: 'node_modules/@modelcontextprotocol/' },
    },
    {
      name: 'no-outside-package',
      comment: 'Nothing imports files outside mcp-server/ (no @devdigest/shared, no server/ code).',
      severity: 'error',
      from: {},
      to: { path: '^\\.\\./' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
  },
};
