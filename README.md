# n8n-nodes-inittasks

n8n nodes for [init.Tasks](https://inittasks.com), the task and notes app.

- **init.Tasks** adds, reads and changes tasks, notes and inbox items from a workflow.
- **init.Tasks Trigger** starts a workflow when something changes in init.Tasks.

[Installation](#installation) | [Credentials](#credentials) | [Operations](#operations) | [Trigger](#trigger) | [Examples](#example-workflows) | [Compatibility](#compatibility) | [Resources](#resources)

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n docs. In n8n, open **Settings → Community nodes → Install** and enter `n8n-nodes-inittasks`.

Until n8n has verified this node, a self-hosted n8n installs it only when `N8N_UNVERIFIED_PACKAGES_ENABLED=true` is set in its environment. Once it is verified, it also appears in the nodes panel on n8n Cloud.

## Credentials

The nodes sign in with a personal API key.

1. In the init.Tasks app, open **settings → api keys** and make a key.
2. Give it the permissions the workflow needs: the read and write permissions for what it touches, and `webhooks:write` if you use the trigger.
3. In n8n, add an **init.Tasks API** credential and paste the key (it starts with `itk_`).

n8n checks the key when you save the credential. See [authentication](https://devs.inittasks.com/authentication) for how keys work.

## Operations

| Resource | Operations |
|---|---|
| Task | Create, Get, Get Many, Update, Complete, Trash |
| Inbox Item | Create (text, a link, or a note) |
| Note | Create |
| Project or Area | Get Many |
| Everything | Search |

- Creating something is safe to retry: the node sends an idempotency key built from the execution, the item and the request, so a retried step does not write a second copy. The same request made twice in one execution returns the first result.
- Dates are days. Only the date part of n8n's date picker is used.
- The node can be used as a tool by an n8n AI agent.

## Trigger

The trigger subscribes to init.Tasks [webhook events](https://devs.inittasks.com/webhooks) when the workflow is activated, and removes the subscription when it is deactivated. Every delivery's signature is checked; anything that does not match is answered with 404 and does not start the workflow.

Each output item has the `event` and, unless **Event Only** is on, the `object` it names, read back from the API. There is no separate "completed" event: a completion arrives as **Task changed**, so check `object.status` for `done`.

The trigger needs:

- an n8n with a public `https` address on port 443 (n8n Cloud, or a self-hosted n8n behind a domain). An n8n on `localhost` cannot receive events;
- an API key with `webhooks:write`. An account can have 25 subscriptions; each active workflow with this trigger uses one.

## Example workflows

**Save starred emails as tasks.** Gmail Trigger (starred) → init.Tasks, Task, Create, with the subject as the title and the email link in the description.

**Post finished tasks to a channel.** init.Tasks Trigger (Task changed) → If (`{{ $json.object.status }}` is `done`) → Slack, send a message with `{{ $json.object.title }}`.

**Capture links from an RSS feed.** RSS Feed Trigger → init.Tasks, Inbox Item, Create, kind Link, with the item's link.

## Compatibility

Built and tested with n8n 3.6 and `@n8n/node-cli` 1.6. It uses no runtime dependencies.

## Resources

- [init.Tasks n8n guide](https://devs.inittasks.com/n8n)
- [init.Tasks API reference](https://devs.inittasks.com/reference)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## License

[MIT](LICENSE.md)
