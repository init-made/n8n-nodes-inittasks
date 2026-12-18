import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';

import { apiRequest } from '../InitTasks/GenericFunctions';

/** Events a subscription can use (devs.inittasks.com/webhooks). */
const EVENTS: Array<{ value: string; name: string }> = [
	['todo.created', 'Task created'],
	['todo.updated', 'Task changed (also when completed)'],
	['todo.deleted', 'Task deleted'],
	['inbox.created', 'Inbox item added'],
	['inbox.updated', 'Inbox item changed'],
	['inbox.deleted', 'Inbox item deleted'],
	['note.created', 'Note created'],
	['note.updated', 'Note changed'],
	['note.deleted', 'Note deleted'],
	['container.created', 'Project or area created'],
	['container.updated', 'Project or area changed'],
	['container.deleted', 'Project or area deleted'],
	['heading.created', 'Heading created'],
	['heading.updated', 'Heading changed'],
	['heading.deleted', 'Heading deleted'],
	['tag.created', 'Tag created'],
	['tag.updated', 'Tag changed'],
	['tag.deleted', 'Tag deleted'],
	['attachment.created', 'Attachment added'],
	['attachment.updated', 'Attachment changed'],
	['attachment.deleted', 'Attachment deleted'],
	['note_folder.created', 'Note folder created'],
	['note_folder.updated', 'Note folder changed'],
	['note_folder.deleted', 'Note folder deleted'],
	['saved_list.created', 'Saved list created'],
	['saved_list.updated', 'Saved list changed'],
	['saved_list.deleted', 'Saved list deleted'],
	['filter.created', 'Filter created'],
	['filter.updated', 'Filter changed'],
	['filter.deleted', 'Filter deleted'],
	['profile.created', 'Profile created'],
	['profile.updated', 'Profile changed'],
	['profile.deleted', 'Profile deleted'],
].map(([value, name]) => ({ value, name }));

/** API paths for reading back the object an event refers to. */
const OBJECT_PATHS: Record<string, string> = {
	todo: '/todos',
	inbox: '/inbox',
	note: '/notes',
	container: '/containers',
	heading: '/headings',
	tag: '/tags',
	attachment: '/attachments',
	note_folder: '/note-folders',
	saved_list: '/saved-lists',
	filter: '/filters',
	profile: '/profiles',
};

const TOLERANCE_SECONDS = 300;

/** Verifies the signature (devs.inittasks.com/webhooks/verify). */
function verifySignature(rawBody: string, header: string, secret: string): boolean {
	const t = Number(/t=(\d+)/.exec(header)?.[1]);
	if (!Number.isFinite(t)) return false;
	if (Math.abs(Date.now() / 1000 - t) > TOLERANCE_SECONDS) return false;
	const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex'), 'utf8');
	return [...header.matchAll(/v1=([0-9a-f]+)/g)].some((m) => {
		const got = Buffer.from(m[1], 'utf8');
		return got.length === expected.length && timingSafeEqual(got, expected);
	});
}

export class InitTasksTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'init.Tasks Trigger',
		name: 'initTasksTrigger',
		icon: { light: 'file:initTasks.svg', dark: 'file:initTasks.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when something changes in init.Tasks',
		defaults: { name: 'init.Tasks Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'initTasksApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName:
					'init.Tasks can only reach an n8n that has a public https address. The API key needs the webhooks permission.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				options: EVENTS,
				default: ['todo.created'],
				description:
					'What starts the workflow. There is no separate completed event: a completion is a "Task changed" whose status is done.',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Event Only',
						name: 'eventOnly',
						type: 'boolean',
						default: false,
						description:
							'Whether to pass on only the event (its type and an ID) instead of also reading the task, note or item it names',
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (!data.webhookId) return false;
				try {
					const hook = await apiRequest.call(this, 'GET', `/webhooks/${String(data.webhookId)}`);
					const events = this.getNodeParameter('events') as string[];
					const same =
						hook.url === this.getNodeWebhookUrl('default') &&
						hook.active === true &&
						JSON.stringify([...(hook.events as string[])].sort()) === JSON.stringify([...events].sort());
					if (same && data.secret) return true;
					// Settings changed: delete it so create() makes a new one.
					await apiRequest.call(this, 'DELETE', `/webhooks/${String(data.webhookId)}`);
				} catch (error) {
					if ((error as NodeApiError).httpCode !== '404') {
						throw new NodeApiError(this.getNode(), error as JsonObject);
					}
				}
				delete data.webhookId;
				delete data.secret;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				const created = await apiRequest.call(this, 'POST', '/webhooks', {
					url: this.getNodeWebhookUrl('default'),
					events: this.getNodeParameter('events') as string[],
					description: `n8n: ${this.getWorkflow().name ?? 'workflow'}`.slice(0, 200),
				});
				data.webhookId = created.id;
				// The API returns the secret only once.
				data.secret = created.secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (data.webhookId) {
					try {
						await apiRequest.call(this, 'DELETE', `/webhooks/${String(data.webhookId)}`);
					} catch (error) {
						if ((error as NodeApiError).httpCode !== '404') return false;
					}
				}
				delete data.webhookId;
				delete data.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const data = this.getWorkflowStaticData('node');
		const raw = (req as unknown as { rawBody?: Buffer }).rawBody;
		const header = String(this.getHeaderData()['x-inittasks-signature'] ?? '');

		if (!raw || typeof data.secret !== 'string' || !verifySignature(raw.toString('utf8'), header, data.secret)) {
			// Answer 404 so the URL doesn't reveal that it exists.
			this.getResponseObject().status(404).end();
			return { noWebhookResponse: true };
		}

		const event = this.getBodyData() as IDataObject;
		if (typeof event.type !== 'string' || event.type.startsWith('webhook.')) return {};

		const output: IDataObject = { event };
		const ref = (event.data ?? {}) as IDataObject;
		const path = OBJECT_PATHS[String(ref.object)];
		const fetchObject = !((this.getNodeParameter('options', {}) as IDataObject).eventOnly === true);
		if (fetchObject && path && ref.id && !event.type.endsWith('.deleted')) {
			try {
				output.object = await apiRequest.call(this, 'GET', `${path}/${encodeURIComponent(String(ref.id))}`);
			} catch (error) {
				// Deleted since the event.
				if ((error as NodeApiError).httpCode !== '404') {
					throw new NodeApiError(this.getNode(), error as JsonObject);
				}
				output.object = null;
			}
		}

		return { workflowData: [this.helpers.returnJsonArray([output])] };
	}
}
