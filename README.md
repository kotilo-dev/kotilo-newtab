# Kotilo New Tab

**A calm new tab page for Chrome and Firefox: your bookmarks bar in a sidebar, plus a clock, weather, calendar, to-dos, notes, news feeds, a Pomodoro timer and exchange rates. In English and Turkish. No account, no tracking, no ads.**

Part of [Kotilo](https://kotilo.dev) · Türkçe: [aşağıda](#türkçe)

![Kotilo New Tab: bookmarks sidebar, clock, search, quick launch, agenda, weather and the picture of the day](store/screenshots/1-main.png)

**How to use it:** see the [illustrated user guide in the wiki](https://github.com/kotilo-dev/kotilo-newtab/wiki).

## Install

- **Chrome** and Chromium browsers (Edge, Brave, Opera): [Chrome Web Store](https://chromewebstore.google.com/detail/kotilo-new-tab/jkalagachkdlnpmbgaoimmgkpgmbnhii)
- **Firefox** 142+: [addons.mozilla.org](https://addons.mozilla.org/firefox/addon/kotilo-new-tab/)

▶ Watch the 50-second tour on YouTube: https://youtu.be/OaJ765YvvEo

## Features

- **Bookmarks sidebar:** browse folders in place, filter the sidebar as you type, search all bookmarks and open tabs, add, edit, delete and drag to reorder. Changes go straight to your browser's bookmarks. With the sidebar hidden, the bookmark button next to "☰ Sidebar" opens the bookmarks bar as a cascading menu.
- **Web search** with the search engine you chose in your browser, or Google, DuckDuckGo, Bing, Ecosia or your own address (⚙ Settings → Region); the results list always ends with "Search the web for …".
- **Command palette:** type `>` in the search box for commands: switch layout, add a to-do (`>todo buy milk`), add to notes, save a link for later (`>read example.com`), add an event or countdown, tick a habit, start the Pomodoro, show or hide a card, open settings.
- **Recent and top sites:** recently closed tabs and your most visited sites, one click away.
- **Saved sessions (own sidebar tab):** save the open tabs of a window under a name you choose, as many times as you like. Each session is a bookmark folder (Other bookmarks › Kotilo sessions); expand it to see its tabs, open them all in a new window, rename or delete it.
- **News:** add any RSS or Atom feed (or a site address; its feed is found automatically) and filter by source.
- **Clock and calendar:** world clocks; a monthly calendar with ISO week numbers and public holidays for your country (from Nager.Date).
- **Weather:** current conditions, hourly and 5-day forecast (Open-Meteo), in °C or °F.
- **Quick launch:** a card of site tiles you pick yourself. Add with +, right-click a tile to edit or remove it, drag to reorder; the list syncs with your browser account.
- **Layouts:** Settings → Appearance is your layout. Changes show at once; press Save to keep them in the open layout, or Save as to store them as a new named layout (for example "Focus" or "Anime") and leave the original untouched. Revert goes back to the saved state. Switch layouts from the top-right menu or the picker at the top of Appearance. A layout remembers the cards and their order, what is shown (including the search bar and world clocks), the accent colour, the background and its own quick launch sites. Layouts other than Default stay on this device. A layout can also open by itself at set hours and days (for example "Work" 09:00–18:00 on weekdays); when the time is over, the page goes back to the previous layout unless you switched yourself.
- **Daily focus, to-dos, notes and Pomodoro**; the Pomodoro card has a Stats tab with minutes and sessions today, a 7-day chart and your streak.
- **Countdown:** days left until a holiday, release or birthday.
- **Habits:** tick each habit once a day; see the last 7 days and your streak.
- **Reading list:** save links for later from the card, the command palette or by right-clicking any page or link ("Add to reading list"). Stays on this device.
- **Agenda:** the next 7 days in one list: your own events, public holidays, countdowns and, optionally, a calendar you connect with its secret iCal (ICS) address (Google, Outlook, Apple).
- **GitHub:** pull requests waiting for your review, your own open pull requests and the unread notification count, with your own personal access token (kept on this device).
- **Markets:** exchange rates in your own currency with a converter; gold, silver, platinum and palladium per ounce or gram; Bitcoin, Ethereum and other major coins. Daily data from the free, public-domain [currency-api](https://github.com/fawazahmed0/exchange-api).
  - Optional **US stocks and ETFs** with your own free [Finnhub](https://finnhub.io) API key.
  - Optional regional fund source: Turkey (TEFAS), off by default.
- **Quote of the day** from BrainyQuote's daily feed, with an offline list as a fallback.
- **Backgrounds:** a new [Wikimedia Commons](https://commons.wikimedia.org/wiki/Commons:Picture_of_the_day) picture of the day (the default for new installs, with author and licence shown), or your own photos and looping videos, stored on your device. Blur and darken sliders help text stay readable.
- **Settings sync** through your browser account; click outside the settings panel to close it; five accent colours or your own as a hex code (#3fa9f5); show, hide, reorder and widen the cards (⇔ makes a card take two places). Cards stay on one row: as many as fit (up to five) are shown, and arrows or a sideways scroll bring in the rest; with only a few cards they keep their size and stay centred. **Backup:** export and import your settings, to-dos, notes, quick launch sites, countdowns, habits, events, reading list and news sources as a JSON file (wallpapers, your Finnhub key and your GitHub token are not included).
- **Language:** English or Turkish, following your browser by default (⚙ Settings → Region and units → Language).

On first run, the base currency, holiday country and units are guessed from your browser language; change them under ⚙ Settings → Region and units.

## Privacy

See [PRIVACY.md](PRIVACY.md). In short: everything stays in your browser; the page only contacts the public services needed to show weather, holidays, rates, the daily quote and the picture of the day.

## Development

The repository root is the Chrome extension source and can be loaded directly with **chrome://extensions → Developer mode → Load unpacked**. The `key` field in `manifest.json` keeps the unpacked extension's ID stable across computers; it is removed from store packages.

```
node build.mjs
```

builds:

- `dist/firefox/`: Firefox package (Gecko ID, data-collection declaration, background script instead of a service worker, no `key`, no `favicon` permission). Check it with `npx web-ext lint` inside that folder.
- `dist/kotilo-newtab-<version>-chrome-store.zip`: Chrome Web Store upload (no `key`).

Sign or submit the Firefox package with `web-ext sign` (`--channel=unlisted` for a self-hosted `.xpi`, `--channel=listed` for addons.mozilla.org) using `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET`.

Rules the code follows: text from outside (bookmarks, feeds, API responses) is never inserted as HTML; links are http(s) only; new sites are reached through optional, per-site permissions where possible.

## Support

Bugs and ideas: [GitHub issues](https://github.com/kotilo-dev/kotilo-newtab/issues).

## Licence

[MIT](LICENSE) © 2026 Kotilo

## Türkçe

Kotilo New Tab, Chrome ve Firefox için yeni sekme sayfası: yer imi çubuğun kenar çubuğunda; saat, hava durumu, takvim, yapılacaklar, not, haber akışları, Pomodoro ve döviz kurlarıyla birlikte. Arayüz Türkçe ve İngilizce; tarayıcı diline göre seçilir, ⚙ Ayarlar → Bölge ve birimler → Dil bölümünden değiştirilir. Arka planda her gün yeni bir Wikimedia Commons fotoğrafı, tarayıcının kendi arama motoruyla web araması, kayıtlı oturumlar, sade mod (Alt+Z) ve yedekleme de var. Hesap yok, izleme yok, reklam yok. Ana para birimi, tatil ülkesi ve birimler ilk açılışta tarayıcı dilinden tahmin edilir; ⚙ Settings → Region and units bölümünden değiştirilir. Türkiye kullanıcıları için TEFAS fonları Settings → Markets → Funds altında açılabilir.

Kurulum: [Chrome Web Mağazası](https://chromewebstore.google.com/detail/kotilo-new-tab/jkalagachkdlnpmbgaoimmgkpgmbnhii) · [Firefox Eklentileri](https://addons.mozilla.org/firefox/addon/kotilo-new-tab/) · [Tanıtım videosu (YouTube)](https://youtu.be/OaJ765YvvEo) · [Kullanım kılavuzu (wiki, İngilizce)](https://github.com/kotilo-dev/kotilo-newtab/wiki)
