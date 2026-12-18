import { createHash } from 'node:crypto';
import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IWebhookFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const BASE_URL = 'https://api.inittasks.com/v1';

type Ctx = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions | IWebhookFunctions;

/** Calls the init.Tasks API. With an idempotency key, a retried write returns the first result. */
export async function apiRequest(
	this: Ctx,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
	idempotencyKey?: string,
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method,
		url: `${BASE_URL}${path}`,
		json: true,
		headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
	};
	if (body !== undefined) options.body = body;
	if (qs !== undefined && Object.keys(qs).length > 0) options.qs = qs;
	try {
		return (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'initTasksApi',
			options,
		)) as IDataObject;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

/** Reads a paged list. `limit` 0 means every page. */
export async function apiRequestAll(
	this: Ctx,
	path: string,
	qs: IDataObject,
	limit: number,
): Promise<IDataObject[]> {
	const out: IDataObject[] = [];
	let cursor: string | null = null;
	do {
		const pageSize = limit > 0 ? Math.min(200, limit - out.length) : 200;
		const page: IDataObject = await apiRequest.call(this, 'GET', path, undefined, {
			...qs,
			limit: pageSize,
			...(cursor ? { cursor } : {}),
		});
		out.push(...((page.data as IDataObject[]) ?? []));
		cursor = (page.next_cursor as string | null) ?? null;
	} while (cursor && (limit === 0 || out.length < limit));
	return limit > 0 ? out.slice(0, limit) : out;
}

/** JSON with sorted keys, so the same body always hashes the same. */
function canonical(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
	if (value !== null && typeof value === 'object') {
		const o = value as Record<string, unknown>;
		return `{${Object.keys(o)
			.sort()
			.map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
			.join(',')}}`;
	}
	return JSON.stringify(value) ?? 'null';
}

/** Same request in the same execution gives the same key; any other request gets a new one. */
export function idempotencyKeyFor(
	this: IExecuteFunctions,
	itemIndex: number,
	method: string,
	path: string,
	body: IDataObject,
): string {
	const seed = [this.getExecutionId(), this.getNode().id, itemIndex, method, path, canonical(body)].join('|');
	return `n8n-${createHash('sha256').update(seed).digest('hex').slice(0, 40)}`;
}

/** Splits "a, b ,c" into ["a", "b", "c"]. */
export function splitList(value: string): string[] {
	return value
		.split(',')
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}
