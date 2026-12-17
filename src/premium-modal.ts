import { App, Modal, Notice, Setting, debounce } from 'obsidian';
import { validateLicense, LicenseStatus } from './license';

interface PremiumPlugin {
	settings: {
		licenseKey: string;
		licenseStatus: LicenseStatus | null;
		isPro: boolean;
	};
	saveSettings(): Promise<void>;
	/** Re-render the toolbar so locked controls unlock right away. */
	updateToolbar?(): void;
}

/** Keys shorter than this are not sent for validation. */
const MIN_KEY_LENGTH = 11;

export class PremiumModal extends Modal {
	private plugin: PremiumPlugin;
	private featureName: string;
	private textInputEl: HTMLInputElement | null = null;
	private statusEl: HTMLElement | null = null;
	private validating = false;
	private closed = false;
	/** The most recent value typed or pasted into the key field. */
	private latestKey = '';
	/** Validate once typing pauses, instead of on every keystroke. */
	private scheduleValidation = debounce(() => { void this.validateLatestKey(); }, 600, true);

	constructor(app: App, plugin: PremiumPlugin, featureName: string) {
		super(app);
		this.plugin = plugin;
		this.featureName = featureName;
	}

	onOpen(): void {
		const { contentEl } = this;
		new Setting(contentEl).setName('Premium feature').setHeading();
		contentEl.createEl('p', {
			text: `"${this.featureName}" is part of Arcadia Toolbar premium.`,
		});
		contentEl.createEl('p', {
			text: 'Purchase a license to unlock all premium features, or enter your existing license key below.',
			cls: 'setting-item-description',
		});

		this.statusEl = contentEl.createEl('p', { cls: 'setting-item-description' });

		new Setting(contentEl)
			.setName('License key')
			.setDesc('Enter your license key')
			.addText(text => {
				this.textInputEl = text.inputEl;
				text
					.setPlaceholder('Xxxx-xxxx-xxxx-xxxx')
					.onChange((value) => {
						this.latestKey = value.trim();
						if (this.latestKey.length >= MIN_KEY_LENGTH) this.scheduleValidation();
					});
			});

		new Setting(contentEl)
			.addButton(btn => btn
				.setButtonText('Get premium')
				.setCta()
				.onClick(() => {
					window.open('https://arcadia-studio.lemonsqueezy.com', '_blank');
				})
			)
			.addButton(btn => btn
				.setButtonText('I have a license key')
				.onClick(() => {
					if (this.textInputEl) {
						this.textInputEl.focus();
					}
				})
			);
	}

	private async validateLatestKey(): Promise<void> {
		const key = this.latestKey;
		if (this.closed || this.validating || key.length < MIN_KEY_LENGTH) return;
		this.validating = true;
		this.statusEl?.setText('Checking license key...');
		try {
			const result = await validateLicense(key);
			if (this.closed) return;
			if (result.outcome === 'valid') {
				this.plugin.settings.licenseKey = key;
				this.plugin.settings.licenseStatus = result.status;
				this.plugin.settings.isPro = true;
				await this.plugin.saveSettings();
				this.plugin.updateToolbar?.();
				new Notice('License activated. Premium features are now unlocked.');
				this.close();
			} else {
				this.statusEl?.setText(result.message);
			}
		} finally {
			this.validating = false;
			// The key may have changed while the request was in flight: check the newest value too
			if (!this.closed && this.latestKey !== key && this.latestKey.length >= MIN_KEY_LENGTH) {
				this.scheduleValidation();
			}
		}
	}

	onClose(): void {
		this.closed = true;
		this.scheduleValidation.cancel();
		this.contentEl.empty();
	}
}
