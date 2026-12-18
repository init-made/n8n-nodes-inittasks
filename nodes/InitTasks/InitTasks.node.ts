import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { apiRequest, apiRequestAll, idempotencyKeyFor, splitList } from './GenericFunctions';


const show = (resource: string, operation: string[]) => ({ show: { resource: [resource], operation } });

const returnAllFields = (resource: string, operation: string): INodeProperties[] => [
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		displayOptions: show(resource, [operation]),
		default: false,
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		displayOptions: { show: { resource: [resource], operation: [operation], returnAll: [false] } },
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
	},
];

const projectField: INodeProperties = {
	displayName: 'Project or Area Name or ID',
	name: 'parentId',
	type: 'options',
	typeOptions: { loadOptionsMethod: 'getContainers' },
	default: '',
	description:
		'Where it goes. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

const todoFields = (forUpdate: boolean): INodeProperties[] => [
	...(forUpdate
		? [
				{
					displayName: 'Title',
					name: 'title',
					type: 'string',
					default: '',
				} as INodeProperties,
			]
		: []),
	{ ...projectField },
	{
		displayName: 'Deadline',
		name: 'deadline',
		type: 'dateTime',
		default: '',
		description: 'The day it is due. Only the date is used.',
	},
	{
		displayName: 'Description',
		name: 'description',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		description: 'Free text under the title. Markdown.',
	},
	{
		displayName: 'Priority',
		name: 'priority',
		type: 'options',
		options: [
			{ name: 'High', value: 'high' },
			{ name: 'Low', value: 'low' },
			{ name: 'Medium', value: 'medium' },
		],
		default: 'medium',
	},
	{
		displayName: 'Profile',
		name: 'profile',
		type: 'string',
		default: '',
		description: 'A profile, by its name or ID',
	},
	{
		displayName: 'Someday',
		name: 'someday',
		type: 'boolean',
		default: false,
		description: 'Whether to park it in someday instead of the open list',
	},
	{
		displayName: 'Start Time',
		name: 'whenTime',
		type: 'string',
		default: '',
		placeholder: '09:30',
		description: 'A start time on the scheduled day, HH:mm on a 24-hour clock',
	},
	{
		displayName: 'Tags',
		name: 'tags',
		type: 'string',
		default: '',
		placeholder: 'work, errands',
		description: 'Tag names, separated by commas. A tag that does not exist yet is created.',
	},
	{
		displayName: 'When',
		name: 'whenDate',
		type: 'dateTime',
		default: '',
		description: 'The day it is scheduled for. Only the date is used.',
	},
];


export class InitTasks implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'init.Tasks',
		name: 'initTasks',
		icon: { light: 'file:initTasks.svg', dark: 'file:initTasks.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Add and change tasks, notes and inbox items in init.Tasks',
		defaults: { name: 'init.Tasks' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'initTasksApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Everything', value: 'everything' },
					{ name: 'Inbox Item', value: 'inboxItem' },
					{ name: 'Note', value: 'note' },
					{ name: 'Project or Area', value: 'container' },
					{ name: 'Task', value: 'todo' },
				],
				default: 'todo',
			},

			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['todo'] } },
				options: [
					{ name: 'Complete', value: 'complete', description: 'Mark a task as done', action: 'Complete a task' },
					{ name: 'Create', value: 'create', description: 'Create a task', action: 'Create a task' },
					{ name: 'Get', value: 'get', description: 'Get a task', action: 'Get a task' },
					{ name: 'Get Many', value: 'getAll', description: 'Get many tasks', action: 'Get many tasks' },
					{ name: 'Trash', value: 'trash', description: 'Move a task to the trash', action: 'Trash a task' },
					{ name: 'Update', value: 'update', description: 'Change a task', action: 'Update a task' },
				],
				default: 'create',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['inboxItem'] } },
				options: [
					{ name: 'Create', value: 'create', description: 'Add something to the inbox', action: 'Create an inbox item' },
				],
				default: 'create',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['note'] } },
				options: [{ name: 'Create', value: 'create', description: 'Create a note', action: 'Create a note' }],
				default: 'create',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['container'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get many projects and areas',
						action: 'Get many projects and areas',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['everything'] } },
				options: [
					{ name: 'Search', value: 'search', description: 'Search tasks, notes and projects by their words', action: 'Search everything' },
				],
				default: 'search',
			},

			{
				displayName: 'Title',
				name: 'title',
				type: 'string',
				required: true,
				displayOptions: show('todo', ['create']),
				default: '',
			},
			{
				displayName: 'Task ID',
				name: 'todoId',
				type: 'string',
				required: true,
				displayOptions: show('todo', ['complete', 'get', 'trash', 'update']),
				default: '',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				displayOptions: show('todo', ['create']),
				default: {},
				options: todoFields(false),
			},
			{
				displayName: 'Update Fields',
				name: 'updateFields',
				type: 'collection',
				placeholder: 'Add Field',
				displayOptions: show('todo', ['update']),
				default: {},
				options: todoFields(true).filter((f) => f.name !== 'someday' && f.name !== 'profile'),
			},
			...returnAllFields('todo', 'getAll'),
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				displayOptions: show('todo', ['getAll']),
				default: {},
				options: [
					{ ...projectField, description: 'Only the tasks in this project or area' },
					{
						displayName: 'Changed Since',
						name: 'updatedSince',
						type: 'dateTime',
						default: '',
						description: 'Only the tasks changed after this moment',
					},
					{
						displayName: 'Scheduled From',
						name: 'whenFrom',
						type: 'dateTime',
						default: '',
					},
					{
						displayName: 'Scheduled To',
						name: 'whenTo',
						type: 'dateTime',
						default: '',
					},
					{
						displayName: 'Status',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'Done', value: 'done' },
							{ name: 'Open', value: 'open' },
							{ name: 'Someday', value: 'someday' },
						],
						default: 'open',
					},
					{
						displayName: 'Tag',
						name: 'tag',
						type: 'string',
						default: '',
						description: 'Only the tasks with this tag',
					},
				],
			},

			{
				displayName: 'Kind',
				name: 'kind',
				type: 'options',
				required: true,
				displayOptions: show('inboxItem', ['create']),
				options: [
					{ name: 'Link', value: 'url', description: 'A web address. init.Tasks fetches its page title.' },
					{ name: 'Note', value: 'note', description: 'A longer text with an optional heading' },
					{ name: 'Text', value: 'text', description: 'A line of text' },
				],
				default: 'text',
			},
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 3 },
				required: true,
				displayOptions: { show: { resource: ['inboxItem'], operation: ['create'], kind: ['text', 'note'] } },
				default: '',
			},
			{
				displayName: 'URL',
				name: 'url',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['inboxItem'], operation: ['create'], kind: ['url'] } },
				default: '',
				placeholder: 'https://example.com/article',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				displayOptions: show('inboxItem', ['create']),
				default: {},
				options: [
					{
						displayName: 'Heading',
						name: 'title',
						type: 'string',
						default: '',
						description: 'A heading for a note. Without one, the apps show the first line.',
					},
					{
						displayName: 'Profile',
						name: 'profile',
						type: 'string',
						default: '',
						description: 'A profile, by its name or ID',
					},
					{
						displayName: 'When',
						name: 'whenDate',
						type: 'dateTime',
						default: '',
						description: 'A day to suggest when the item is filed. Only the date is used.',
					},
				],
			},

			{
				displayName: 'Body',
				name: 'body',
				type: 'string',
				typeOptions: { rows: 6 },
				required: true,
				displayOptions: show('note', ['create']),
				default: '',
				description: 'The note itself, in Markdown',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				displayOptions: show('note', ['create']),
				default: {},
				options: [
					{ ...projectField, description: 'The project or area the note belongs to' },
					{
						displayName: 'Heading',
						name: 'title',
						type: 'string',
						default: '',
						description: 'A heading for the note. Without one, the apps show the first line.',
					},
					{
						displayName: 'Pinned',
						name: 'pinned',
						type: 'boolean',
						default: false,
						description: 'Whether to pin the note',
					},
					{
						displayName: 'Profile',
						name: 'profile',
						type: 'string',
						default: '',
						description: 'A profile, by its name or ID',
					},
					{
						displayName: 'Tags',
						name: 'tags',
						type: 'string',
						default: '',
						placeholder: 'ideas, reading',
						description: 'Tag names, separated by commas',
					},
				],
			},

			...returnAllFields('container', 'getAll'),
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				displayOptions: show('container', ['getAll']),
				default: {},
				options: [
					{
						displayName: 'Kind',
						name: 'kind',
						type: 'options',
						options: [
							{ name: 'Area', value: 'area' },
							{ name: 'Project', value: 'project' },
							{ name: 'Subproject', value: 'subproject' },
						],
						default: 'project',
					},
					{
						displayName: 'Status',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'Active', value: 'active' },
							{ name: 'Archived', value: 'archived' },
						],
						default: 'active',
					},
				],
			},

			{
				displayName: 'Query',
				name: 'query',
				type: 'string',
				required: true,
				displayOptions: show('everything', ['search']),
				default: '',
				description: 'Words to look for in titles and text',
			},
			...returnAllFields('everything', 'search'),
		],
	};

	methods = {
		loadOptions: {
			async getContainers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const rows = await apiRequestAll.call(this, '/containers', { status: 'active' }, 0);
				return rows
					.filter((r) => r.kind !== 'list')
					.map((r) => ({
						name: `${String(r.name ?? 'untitled')} (${String(r.kind)})`,
						value: String(r.id),
					}))
					.sort((a, b) => a.name.localeCompare(b.name));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const result = await run.call(this, resource, operation, i);
				const rows = Array.isArray(result) ? result : [result];
				for (const row of rows) returnData.push({ json: row, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}


/** Turns a date string, Luxon DateTime or Date into yyyy-MM-dd, without converting to UTC. */
function day(this: IExecuteFunctions, value: unknown, field: string, itemIndex: number): string | undefined {
	if (value === undefined || value === null || value === '') return undefined;
	if (typeof value === 'string') {
		const m = /^\d{4}-\d{2}-\d{2}/.exec(value.trim());
		if (m) return m[0];
	} else if (value instanceof Date && !Number.isNaN(value.getTime())) {
		const p = (n: number) => String(n).padStart(2, '0');
		return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())}`;
	} else if (typeof value === 'object' && typeof (value as { toISODate?: unknown }).toISODate === 'function') {
		const iso = (value as { toISODate: () => string | null }).toISODate();
		if (iso) return iso;
	}
	throw new NodeOperationError(this.getNode(), `${field} is not a date`, {
		itemIndex,
		description: 'Use a day such as 2026-12-24, or pick one in the date field.',
	});
}

function todoBody(this: IExecuteFunctions, fields: IDataObject, i: number): IDataObject {
	const body: IDataObject = {};
	if (typeof fields.title === 'string' && fields.title !== '') body.title = fields.title;
	if (fields.parentId) body.parentId = fields.parentId;
	if (fields.description) body.description = fields.description;
	if (fields.priority) body.priority = fields.priority;
	if (fields.profile) body.profile = fields.profile;
	if (fields.someday === true) body.status = 'someday';
	if (fields.whenTime) body.whenTime = fields.whenTime;
	if (typeof fields.tags === 'string' && fields.tags !== '') body.tags = splitList(fields.tags);
	const when = day.call(this, fields.whenDate, 'When', i);
	if (when) body.whenDate = when;
	const deadline = day.call(this, fields.deadline, 'Deadline', i);
	if (deadline) body.deadline = deadline;
	return body;
}

async function run(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	const post = (path: string, body: IDataObject) =>
		apiRequest.call(this, 'POST', path, body, undefined, idempotencyKeyFor.call(this, i, 'POST', path, body));
	const limitOf = () =>
		(this.getNodeParameter('returnAll', i) as boolean) ? 0 : (this.getNodeParameter('limit', i) as number);
	const todoId = () => encodeURIComponent(this.getNodeParameter('todoId', i) as string);

	if (resource === 'todo') {
		if (operation === 'create') {
			const body = {
				...todoBody.call(this, this.getNodeParameter('additionalFields', i) as IDataObject, i),
				title: this.getNodeParameter('title', i) as string,
			};
			return post('/todos', body);
		}
		if (operation === 'get') return apiRequest.call(this, 'GET', `/todos/${todoId()}`);
		if (operation === 'update') {
			const body = todoBody.call(this, this.getNodeParameter('updateFields', i) as IDataObject, i);
			if (Object.keys(body).length === 0) {
				throw new NodeOperationError(this.getNode(), 'Add at least one field to change', { itemIndex: i });
			}
			return apiRequest.call(this, 'PATCH', `/todos/${todoId()}`, body);
		}
		if (operation === 'complete') {
			return post(`/todos/${todoId()}/complete`, {});
		}
		if (operation === 'trash') return apiRequest.call(this, 'POST', `/todos/${todoId()}/trash`, {});
		if (operation === 'getAll') {
			const f = this.getNodeParameter('filters', i) as IDataObject;
			const qs: IDataObject = {};
			if (f.parentId) qs.parent_id = f.parentId;
			if (f.status) qs.status = f.status;
			if (f.tag) qs.tag = f.tag;
			const from = day.call(this, f.whenFrom, 'Scheduled From', i);
			if (from) qs.when_from = from;
			const to = day.call(this, f.whenTo, 'Scheduled To', i);
			if (to) qs.when_to = to;
			if (typeof f.updatedSince === 'string' && f.updatedSince !== '') {
				qs.updated_since = new Date(f.updatedSince).toISOString();
			}
			return apiRequestAll.call(this, '/todos', qs, limitOf());
		}
	}

	if (resource === 'inboxItem' && operation === 'create') {
		const kind = this.getNodeParameter('kind', i) as string;
		const extra = this.getNodeParameter('additionalFields', i) as IDataObject;
		const body: IDataObject = { kind };
		if (kind === 'url') body.url = this.getNodeParameter('url', i) as string;
		else body.text = this.getNodeParameter('text', i) as string;
		if (extra.title) body.title = extra.title;
		if (extra.profile) body.profile = extra.profile;
		const when = day.call(this, extra.whenDate, 'When', i);
		if (when) body.whenDate = when;
		return post('/inbox', body);
	}

	if (resource === 'note' && operation === 'create') {
		const extra = this.getNodeParameter('additionalFields', i) as IDataObject;
		const body: IDataObject = {};
		body.body = this.getNodeParameter('body', i) as string;
		if (extra.title) body.title = extra.title;
		if (extra.parentId) body.parentId = extra.parentId;
		if (extra.pinned === true) body.pinned = true;
		if (extra.profile) body.profile = extra.profile;
		if (typeof extra.tags === 'string' && extra.tags !== '') body.tags = splitList(extra.tags);
		return post('/notes', body);
	}

	if (resource === 'container' && operation === 'getAll') {
		const f = this.getNodeParameter('filters', i) as IDataObject;
		const qs: IDataObject = {};
		if (f.kind) qs.kind = f.kind;
		if (f.status) qs.status = f.status;
		return apiRequestAll.call(this, '/containers', qs, limitOf());
	}

	if (resource === 'everything' && operation === 'search') {
		const q = this.getNodeParameter('query', i) as string;
		return apiRequestAll.call(this, '/search', { q }, limitOf());
	}

	throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not supported`, { itemIndex: i });
}
