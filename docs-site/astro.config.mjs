// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// Each group lists one folder of docs/user-guide; a new page in a folder appears on its own.
// `id` is the group's Bahasa Indonesia label, taken from the app's own menu words where it has one.
const group = (label, id, directory) => ({
	label,
	translations: { id },
	items: [{ autogenerate: { directory } }],
});
const section = (label, id, items) => ({ label, translations: { id }, items });

export default defineConfig({
	site: 'https://docs.pmo-portal.com',
	integrations: [
		starlight({
			title: { en: 'PMO user guide', id: 'Panduan pengguna PMO' },
			favicon: '/favicon.svg',
			customCss: ['./src/styles/custom.css'],
			// English stays at the site root; Bahasa Indonesia pages live under /id/. Starlight shows the
			// language menu in the header and falls back to English for a page with no Bahasa part.
			defaultLocale: 'root',
			locales: {
				root: { label: 'English', lang: 'en' },
				id: { label: 'Bahasa Indonesia', lang: 'id' },
			},
			sidebar: [
				{ label: 'Start here', translations: { id: 'Mulai di sini' }, link: '/' },
				// ponytail: fixed reading order here only; other groups sort by title.
				section('Getting started', 'Memulai', [
					'getting-started/sign-in',
					'getting-started/home-screen',
					'getting-started/roles-and-access',
					'getting-started/profile-and-preferences',
					'getting-started/pmo-on-your-phone',
				]),
				section('Everyday work', 'Pekerjaan sehari-hari', [
					group('Approvals', 'Persetujuan', 'approvals'),
					group('Timesheets', 'Lembar waktu', 'timesheets'),
					group('My work', 'Pekerjaan saya', 'my-work'),
				]),
				section('Field and site work', 'Pekerjaan lapangan', [
					group('Site reports', 'Laporan lapangan', 'site-reports'),
					group('Site issues', 'Isu lokasi', 'site-issues'),
					group('Safety and incidents', 'Keselamatan dan insiden', 'safety'),
					group('Crews and attendance', 'Kru dan kehadiran', 'crews'),
					group('Material requests', 'Permintaan material', 'material-requests'),
					group('Tasks', 'Tugas', 'tasks'),
				]),
				group('Stock', 'Stok', 'stock'),
				group('Equipment', 'Peralatan', 'equipment'),
				section('Projects and sales', 'Proyek dan penjualan', [
					group('Projects', 'Proyek', 'projects'),
					group('Sales', 'Penjualan', 'sales'),
				]),
				section('Purchasing and expenses', 'Pengadaan dan biaya', [
					group('Purchasing', 'Pengadaan', 'purchasing'),
					group('Expenses and site cash', 'Biaya dan kas lapangan', 'expenses'),
				]),
				group('Finance', 'Keuangan', 'finance'),
				group('Office and contracts', 'Kantor dan kontrak', 'office'),
				group('Administration', 'Administrasi', 'administration'),
			],
		}),
	],
});
