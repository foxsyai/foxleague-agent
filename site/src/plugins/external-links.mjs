// External links open in a new tab, as on docs.foxleague.ai (internal links are relative and stay in-page).
// A rehype plugin, run by the unified processor of @astrojs/markdown-remark that astro.config.mjs sets as
// `markdown.processor`. Under astro 6 it sat in astro.config.mjs under `markdown.rehypePlugins`; astro 7 renders with
// Sätteri unless told otherwise (DEP-5). It is a file of its own so that a test can run it.
export function rehypeExternalLinksNewTab() {
	return (/** @type {any} */ tree) => {
		const visit = (/** @type {any} */ node) => {
			if (node.type === 'element' && node.tagName === 'a' && typeof node.properties?.href === 'string' && /^https?:\/\//i.test(node.properties.href)) {
				node.properties.target = '_blank';
				node.properties.rel = ['noopener', 'noreferrer'];
			}
			if (Array.isArray(node.children)) node.children.forEach(visit);
		};
		visit(tree);
	};
}
