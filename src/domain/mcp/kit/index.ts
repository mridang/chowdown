/**
 * @packageDocumentation
 *
 * Public surface of the lib/mcp package: a reusable MCP server library.
 *
 * An app brings its tools, each a class extending {@link McpTool}, and says
 * which scopes it offers and which of its own failures are worth explaining.
 * Everything else — the protocol, the catalogue, the argument checking and the
 * call path — is here and is the same in every app that uses it.
 */
export {
  type AnyMcpTool,
  type ArgumentSpellings,
  McpTool,
  READS,
  READS_THE_WEB,
  type ToolAnnotations,
  type ToolArgs,
  type WriteEffects,
  writes,
} from '@/domain/mcp/kit/tool';
export { type NameOf, ToolRegistry } from '@/domain/mcp/kit/registry';
export {
  type AdvertisedAnnotations,
  type AdvertisedTool,
  type SecurityScheme,
  ToolCatalogue,
} from '@/domain/mcp/kit/catalogue';
export { ReadWriteScopes, type ScopePolicy } from '@/domain/mcp/kit/scopes';
export {
  ArgumentChecker,
  type CheckedArguments,
} from '@/domain/mcp/kit/arguments';
export {
  type FailureExplainer,
  NoExplanations,
} from '@/domain/mcp/kit/failures';
export {
  type FailureLog,
  ToolInvoker,
  type ToolInvokerOptions,
} from '@/domain/mcp/kit/invoker';
export {
  dataResult,
  errorResult,
  type JsonContent,
  type TextContent,
  textResult,
  type ToolResult,
} from '@/domain/mcp/kit/results';
export {
  ANNOTATION_KEYWORDS,
  CHECKED_KEYWORDS,
  describeArguments,
  type JsonSchema,
  type JsonType,
  isJsonObject,
  NOT_BLANK,
  PROBLEMS_SHOWN,
  unsupportedKeywords,
  validateJson,
} from '@/domain/mcp/kit/json-schema';
export {
  ERROR_HEADER_MISMATCH,
  ERROR_INTERNAL,
  ERROR_INVALID_PARAMS,
  ERROR_INVALID_REQUEST,
  ERROR_METHOD_NOT_FOUND,
  ERROR_PARSE,
  ERROR_UNSUPPORTED_VERSION,
  LEGACY_VERSIONS,
  MODERN_VERSION,
  type ParsedMessage,
  type ProtocolMessage,
  type ProtocolRefusal,
  type RefusalSpec,
  type ReplyId,
  RpcError,
  SUPPORTED_VERSIONS,
  checkBatch,
  checkRequestHeaders,
  declaredVersion,
  decodeHeaderValue,
  errorBody,
  headerVersion,
  isAllowedOrigin,
  isModernRequest,
  isNotification,
  isPlainObject,
  negotiateLegacyVersion,
  parseAllowedOrigins,
  parseMessage,
  protocolRefusal,
  replyIdOf,
  withoutId,
} from '@/domain/mcp/kit/protocol';
export {
  type CacheHint,
  type JsonRpcErrorBody,
  type JsonRpcMessage,
  type JsonRpcResponse,
  type McpMethod,
  McpServer,
  type McpServerOptions,
} from '@/domain/mcp/kit/server';
export {
  canonicalArguments,
  limitArg,
  numberArg,
  offsetArg,
  stringArg,
  stringListArg,
  textArg,
} from '@/domain/mcp/kit/tool-args';
export {
  BackendFailureError,
  InvalidToolArgumentsError,
  UnknownToolError,
} from '@/domain/mcp/kit/tool-errors';
