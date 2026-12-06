export { countsAsActivity, getLastApiActivityAt, isBackgroundPoll, markApiActivity, subscribeApiActivity } from './activity';
export { request, requestWithHeaders, isAbortError, setUnauthorizedHandler, setRequestInterceptor } from './httpClient';
export type { RequestOptions, RequestInterceptor } from './httpClient';
export { ApiError, isApiError, InvalidResponseError, UserFacingError, describeError } from './apiError';
export {
  asRow,
  asRows,
  reqStr,
  reqId,
  optStr,
  optStrOrNull,
  reqNum,
  optNum,
  reqBool,
  reqStrList,
  reqNumList,
  reqEnum,
  reqTime,
  optTime,
  optRows,
  nullIfEmpty,
} from './dto';
export type { Row } from './dto';
export { useQuery, useAction, useExclusiveAction, dataOr, allLoaded } from './hooks';
export { expectedUpdatedAt, isStaleError, latestById, useStaleGuard, withStaleNotice } from './latest';
export { BULK_MAX, bulkCall, settleBulk } from './bulk';
export type { BulkResults } from './bulk';
export { clearQueryCache, defineQuery, OPERATION_WRITES, queryClient, refreshActiveQueries } from './queryClient';
export { openServerEvents, useServerEvents } from './serverEvents';
export { useServerEventsHealthy } from './serverEventsHealth';
export type { QueryDef } from './queryClient';
export { mockApiError, mockCheckFresh, mockCustomerSession, mockTripCrew, mockTripStatus } from './mockKit';
export type { MockTripCrew } from './mockKit';
export type { QueryState } from './hooks';
