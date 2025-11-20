# Readable Settings

An Obsidian plugin that allows you to quickly adjust font size and line length from the status bar.

## Features

- 📊 Display current font size, line length, and zoom level in the status bar
- 🎚️ Click to open a popover with sliders for real-time adjustment
- 🔍 Zoom feature to adjust font size and line length proportionally (customizable)
- ⌨️ Keyboard shortcuts for quick Zoom in/out adjustment
- 🔄 Individual reset buttons for each setting to instantly restore default values
- 🔁 Reset all settings to defaults with a single click
- ⚙️ Customize default values and slider ranges in the settings tab

## Installation

### Development Mode Installation

1. Copy this folder to your Obsidian vault's `.obsidian/plugins/` directory
2. Navigate to the plugin folder in terminal:
   ```bash
   cd /path/to/your/vault/.obsidian/plugins/readable-settings
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Build the plugin:
   ```bash
   npm run build
   ```
5. Enable the plugin in Obsidian

### Auto-build During Development

```bash
npm run dev
```

This command will automatically rebuild when files change.

## Usage

1. After enabling the plugin, you'll see "📏 16px | 700px | 100%" in the bottom status bar
   - At 150% Zoom: "📏 24px | 1050px | 150%" (shows actual applied values)
2. Click to open the popover
3. Drag the sliders for real-time adjustment:
   - **Zoom**: Adjust font size and line length proportionally (50%~200%)
   - **Font Size**: Adjust the actual displayed font size (line length remains fixed)
   - **Line Length**: Directly adjust the editor width in pixels (font size remains fixed)
4. Click the 🔄 button on the right side of each slider to reset individual values to defaults
5. Close by clicking outside the popover or pressing ESC

### Keyboard Shortcuts

You can assign shortcuts to the following commands in Settings > Hotkeys:

- **Zoom in**: Increase Zoom by 5% (e.g., 100% → 105% → 110%)
- **Zoom out**: Decrease Zoom by 5% (e.g., 100% → 95% → 90%)

**Recommended Shortcuts:**
- Zoom in: `Ctrl/Cmd + =` (Plus)
- Zoom out: `Ctrl/Cmd + -` (Minus)

## Setting Ranges

- **Zoom**: 50% ~ 200% (default: 100%, 5% increments) - min/max values customizable
- **Font Size**: 12px ~ 24px (default: 16px) - min/max values customizable
- **Line Length**: 300px ~ auto (default: 700px, matches Obsidian default) - directly controls editor width in pixels

## Notes

- Line length only applies when Obsidian's "Readable line length" option is enabled
- **Line length is displayed in pixels**: Provides precise and intuitive control over editor width
- **Maximum line length automatically adjusts to editor width** - when the window is resized, the slider's maximum value updates automatically
- **Zoom feature**: Adjusts font size and editor width proportionally to **maintain consistent layout**
  - Example: 150% Zoom → Font 16px → 24px, Editor width 700px → 1050px
- **Font Size label**: The Font Size in the popover shows the **actual displayed size** (base × zoom)
- **Font Size slider**: When Zoom changes, the slider's range (min/max) and thumb position adjust in real-time to match the actual screen size
  - Example: At 150% Zoom, slider range becomes 18px-36px (12px-24px × 1.5)
- **Individual adjustment**: Adjusting Font Size or Line Length individually only changes that specific value
- **Individual reset**: Click the 🔄 icon on the right side of each slider to reset only that value to default
- **Reset all**: In the settings tab, click "Reset to Defaults" to reset all values to initial settings at once
- **Disabling the plugin**: When you disable the plugin, all setting values are automatically removed, reverting to Obsidian's default settings
- **Slider range customization**: You can set the minimum/maximum values for Zoom and Font Size as desired
- Settings are automatically saved

## License

MIT
