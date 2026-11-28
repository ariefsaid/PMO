// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// Each group lists one folder of docs/user-guide; a new page in a folder appears on its own.
const group = (label, directory) => ({ label, items: [{ autogenerate: { directory } }] });

export default defineConfig({
	site: 'https://docs.pmo-portal.com',
	integrations: [
		starlight({
			title: 'PMO user guide',
			favicon: '/favicon.svg',
			sidebar: [
				{ label: 'Start here', link: '/' },
				group('Getting started', 'getting-started'),
				{
					label: 'Everyday work',
					items: [
						group('Approvals', 'approvals'),
						group('Timesheets', 'timesheets'),
						group('My work', 'my-work'),
					],
				},
				{
					label: 'Field and site work',
					items: [
						group('Site reports', 'site-reports'),
						group('Site issues', 'site-issues'),
						group('Safety and incidents', 'safety'),
						group('Crews and attendance', 'crews'),
						group('Material requests', 'material-requests'),
						group('Tasks', 'tasks'),
					],
				},
				group('Stock', 'stock'),
				group('Equipment', 'equipment'),
				{
					label: 'Projects and sales',
					items: [group('Projects', 'projects'), group('Sales', 'sales')],
				},
				{
					label: 'Purchasing and expenses',
					items: [group('Purchasing', 'purchasing'), group('Expenses and site cash', 'expenses')],
				},
				group('Finance', 'finance'),
				group('Office and contracts', 'office'),
				group('Administration', 'administration'),
			],
		}),
	],
});
