import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class InitTasksApi implements ICredentialType {
	name = 'initTasksApi';

	displayName = 'init.Tasks API';

	icon: Icon = {
		light: 'file:../nodes/InitTasks/initTasks.svg',
		dark: 'file:../nodes/InitTasks/initTasks.dark.svg',
	};

	documentationUrl = 'https://devs.inittasks.com/n8n';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'itk_…',
			description:
				'A personal API key. Make one in the init.Tasks app under settings, API keys. Give it write access if the workflow creates or changes anything.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.inittasks.com/v1',
			url: '/me',
			method: 'GET',
		},
	};
}
