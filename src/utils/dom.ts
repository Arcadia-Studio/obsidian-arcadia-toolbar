import { MarkdownView, Notice, normalizePath } from 'obsidian';
import type { ArcadiaPluginInterface, EditorContext } from '../types';

/**
 * Private API wrappers. All private API access is isolated here using typed unknown casts.
 * Each cast is documented with why it is necessary.
 */

/** Check if a community or core plugin is enabled. Uses private APIs: app.plugins / app.internalPlugins */
export function isPluginEnabled(plugin: ArcadiaPluginInterface, pluginId: string): boolean {
	const appWithPlugins = plugin.app as unknown as {
		plugins?: { enabledPlugins?: Set<string> };
		internalPlugins?: { getEnabledPluginById?: (id: string) => unknown };
	};
	if (appWithPlugins.plugins?.enabledPlugins?.has(pluginId)) return true;
	return Boolean(appWithPlugins.internalPlugins?.getEnabledPluginById?.(pluginId));
}

/** Execute an Obsidian command by ID. Uses private API: app.commands.executeCommandById */
export function executeCommand(plugin: ArcadiaPluginInterface, commandId: string): void {
	const commands = (plugin.app as unknown as { commands?: { executeCommandById?(id: string): boolean } }).commands;
	const ran = commands?.executeCommandById?.(commandId) ?? false;
	if (!ran) {
		new Notice('That action is not available right now. The command may require a different view or a plugin that is not enabled.');
	}
}

/** Open a command result in a new split leaf */
export function openInNewLeaf(plugin: ArcadiaPluginInterface, commandId: string): void {
	const leaf = plugin.app.workspace.getLeaf('split');
	plugin.app.workspace.setActiveLeaf(leaf);
	executeCommand(plugin, commandId);
}

/** Get active editor context (editor + view), or null if not in editing mode */
export function getActiveEditor(plugin: ArcadiaPluginInterface): EditorContext | null {
	const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
	if (!view) return null;
	return { editor: view.editor, view };
}

/** Get active markdown view (reading or editing) */
export function getActiveMarkdownView(plugin: ArcadiaPluginInterface): MarkdownView | null {
	return plugin.app.workspace.getActiveViewOfType(MarkdownView);
}

/** Check if reading view is active */
export function isReadingView(view: MarkdownView): boolean {
	return view.getMode() === 'preview';
}

/** Get recently opened file paths, most recent first */
export function getRecentFiles(plugin: ArcadiaPluginInterface): string[] {
	return plugin.app.workspace.getLastOpenFiles();
}

/** Get unresolved links. Uses private API: metadataCache.unresolvedLinks */
export function getUnresolvedLinks(plugin: ArcadiaPluginInterface): Record<string, Record<string, number>> | null {
	return (plugin.app.metadataCache as unknown as { unresolvedLinks?: Record<string, Record<string, number>> }).unresolvedLinks || null;
}

// ============================================================================
// REVIEW TAB HELPERS
// ============================================================================

export function showWordCountGoal(_plugin: ArcadiaPluginInterface, editor: { getValue(): string }): void {
	const text = editor.getValue();
	const words = text.trim().split(/\s+/).filter(w => w.length > 0).length;
	const targets = [250, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000];
	const nextTarget = targets.find(t => t > words) || targets[targets.length - 1];
	const progress = Math.min(100, Math.round((words / nextTarget) * 100));
	const bar = '\u2588'.repeat(Math.round(progress / 5)) + '\u2591'.repeat(20 - Math.round(progress / 5));
	new Notice(
		`Writing goal progress\n` +
		`Words: ${words.toLocaleString()} / ${nextTarget.toLocaleString()}\n` +
		`[${bar}] ${progress}%\n` +
		`Remaining: ${Math.max(0, nextTarget - words).toLocaleString()} words`,
		10000
	);
}

/** The utterance started by this plugin, so unload only stops our own speech */
let activeUtterance: SpeechSynthesisUtterance | null = null;

export function readAloud(plugin: ArcadiaPluginInterface): void {
	const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
	if (!view) { new Notice('No active note'); return; }
	const text = view.editor.getSelection() || view.editor.getValue();
	if (!text.trim()) { new Notice('No text to read'); return; }
	if (!window.speechSynthesis) { new Notice('Browser does not support text-to-speech'); return; }
	window.speechSynthesis.cancel();
	const utterance = new SpeechSynthesisUtterance(text);
	utterance.rate = 1.0;
	utterance.pitch = 1.0;
	utterance.onend = utterance.onerror = () => {
		if (activeUtterance === utterance) activeUtterance = null;
	};
	activeUtterance = utterance;
	window.speechSynthesis.speak(utterance);
	new Notice('Reading aloud...');
}

export function stopSpeaking(): void {
	if (window.speechSynthesis) {
		window.speechSynthesis.cancel();
		activeUtterance = null;
		new Notice('Stopped speaking');
	}
}

/** Stop speech this plugin started (used on unload) */
export function cancelOwnSpeech(): void {
	if (activeUtterance && window.speechSynthesis) {
		window.speechSynthesis.cancel();
	}
	activeUtterance = null;
}

export function showDocStats(plugin: ArcadiaPluginInterface): void {
	const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
	if (!view) { new Notice('No active note'); return; }
	const text = view.editor.getValue();
	const words = text.trim().split(/\s+/).filter(w => w.length > 0).length;
	const chars = text.length;
	const charsNoSpaces = text.replace(/\s/g, '').length;
	const lines = text.split('\n').length;
	const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 0).length;
	const readingTime = Math.ceil(words / 225);
	new Notice(
		`Document statistics\n` +
		`Words: ${words.toLocaleString()}\n` +
		`Characters: ${chars.toLocaleString()} (${charsNoSpaces.toLocaleString()} without spaces)\n` +
		`Lines: ${lines.toLocaleString()}\n` +
		`Paragraphs: ${paragraphs.toLocaleString()}\n` +
		`Reading time: ~${readingTime} min`,
		10000
	);
}

/** Create unresolved pages in a "New Pages" folder */
export async function createUnresolvedPages(plugin: ArcadiaPluginInterface): Promise<void> {
	const unresolvedLinks = getUnresolvedLinks(plugin);
	if (!unresolvedLinks) {
		new Notice('No unresolved links data available');
		return;
	}

	const unresolvedSet = new Set<string>();
	for (const sourcePath of Object.keys(unresolvedLinks)) {
		for (const linkName of Object.keys(unresolvedLinks[sourcePath])) {
			const existing = plugin.app.metadataCache.getFirstLinkpathDest(linkName, '');
			if (!existing) {
				unresolvedSet.add(linkName);
			}
		}
	}

	if (unresolvedSet.size === 0) {
		new Notice('All linked pages already exist!');
		return;
	}

	const folderPath = 'New Pages';
	const folder = plugin.app.vault.getAbstractFileByPath(folderPath);
	if (!folder) {
		await plugin.app.vault.createFolder(folderPath);
	}

	let created = 0;
	let failed = 0;
	for (const name of unresolvedSet) {
		const filePath = normalizePath(`${folderPath}/${name}.md`);
		const exists = plugin.app.vault.getAbstractFileByPath(filePath);
		if (!exists) {
			try {
				await plugin.app.vault.create(filePath, `# ${name}\n\n`);
				created++;
			} catch (err) {
				// Link names can contain characters or subpaths the vault rejects
				failed++;
				console.error(`Arcadia Toolbar: could not create "${filePath}"`, err);
			}
		}
	}

	const summary = `Created ${created} new page${created !== 1 ? 's' : ''} in "${folderPath}/" folder`;
	new Notice(failed > 0 ? `${summary} (${failed} could not be created)` : summary);
}
