import type { TranslateFn } from '@/core/i18n/translate'

/** Unit-test English table aligned with a subset of en messages. */
const EN: Record<string, string> = {
  popup_empty_no_memory_title: 'Nothing in your vault yet',
  popup_empty_no_memory_body_importing:
    "We're still following your bookmarks. You can also highlight a line to keep—once it’s saved, find it in your own words.",
  popup_empty_no_memory_body_prefix: ' ',
  popup_empty_no_memory_body_suffix:
    ', or highlight a line to save. Then come back and find it in your own words.',
  popup_empty_no_memory_body_ingest_on_empty:
    'Save a highlight, or check following Chrome bookmarks in Settings.',
  popup_empty_import_bookmarks: 'Follow Chrome bookmarks',
  popup_empty_import_bookmarks_aria: 'Open Settings to turn on following Chrome bookmarks',
  popup_first_save_title: 'Save a line first',
  popup_first_save_body_prefix:
    "Let's start right here. Save a line first. If anything's unclear, check ",
  popup_first_save_help_link: 'Help',
  popup_first_save_body_suffix: '.',
  popup_first_save_body_importing:
    "We're following your bookmarks. You can also highlight a line now—once it is saved, find it in your own words.",
  popup_getting_started_quiet_title: 'What you save will appear here',
  popup_getting_started_quiet_body:
    "There's nothing here yet. Start with the Getting Started guide—turn on following Chrome bookmarks or save a demo line.",
  popup_first_data_title: 'Nice work',
  popup_first_data_body: 'Your first memories are in. Ask me whenever you want to find something.',
  popup_open_bookmark_settings: 'Open bookmark settings',
  popup_empty_vault_empty_title: 'Nothing saved yet',
  popup_empty_vault_empty_body_prefix: 'Your vault is empty. ',
  popup_empty_vault_empty_body_suffix:
    ' or save an excerpt first, then try again in your own words.',
  popup_empty_vault_empty_body_importing:
    "We're still following your bookmarks. Save an excerpt if you want something to find right away.",
  popup_empty_vault_empty_body_ingest_on_empty:
    'Your vault is still empty. Save a highlight, then come back with any clue in your own words.',
  popup_no_match_title_with_clue: 'No match for "$1"',
  popup_no_match_title: 'No matching memory yet',
  popup_no_match_body: 'Nothing close enough turned up. Try another detail that stuck with you.',
  popup_welcome_title: 'What are you looking for?',
  popup_welcome_body: 'Just say whatever comes to mind.',
  popup_vault_unknown_title: 'Checking your vault…',
  popup_vault_unknown_body: 'Hang on—looking at what’s in your vault.',
  popup_vault_probe_failed_title: 'Couldn’t check your vault',
  popup_vault_probe_failed_body: 'Something went wrong while reading your vault. Try again.',
  popup_greeting_morning: 'Good morning',
  popup_greeting_afternoon: 'Good afternoon',
  popup_greeting_evening: 'Good evening',
  popup_greeting_night: 'Good night',
  popup_greeting_morning_named: "Hi $1, how's your day going?",
  popup_greeting_afternoon_named: "Hi $1, how's your day going?",
  popup_greeting_evening_named: "Hi $1, how's your day going?",
  popup_greeting_night_named: "Hi $1, how's your day going?",
  explain_field_title: 'title',
  explain_field_text_excerpt: 'excerpt',
  explain_field_excerpt_context: 'context',
  explain_field_page_title: 'page title',
  explain_field_source_label: 'Source note',
  explain_field_summary: 'summary',
  explain_field_domain: 'domain',
  explain_field_url: 'url',
  explain_field_keywords: 'keywords',
  explain_field_tags: 'tags',
  explain_field_note: 'note',
  explain_field_memory_note: 'restated note',
  explain_field_embedding: 'related meaning',
  explain_field_hybrid_rrf: 'overall fit',
  explain_field_constraint_neighborhood: 'type match',
  explain_field_behavior_preference: 'browsing activity',
  explain_field_outcome_pair: 'past confirmed find',
  explain_field_related_guess: 'related guess',
  explain_field_short_title: 'title',
  explain_field_short_text_excerpt: 'excerpt',
  explain_field_short_excerpt_context: 'context',
  explain_field_short_page_title: 'page',
  explain_field_short_source_label: 'Source note',
  explain_field_short_summary: 'summary',
  explain_field_short_domain: 'domain',
  explain_field_short_url: 'url',
  explain_field_short_keywords: 'keywords',
  explain_field_short_tags: 'tags',
  explain_field_short_note: 'note',
  explain_field_short_memory_note: 'restated note',
  explain_field_short_embedding: 'meaning',
  explain_field_short_hybrid_rrf: 'overall fit',
  explain_field_short_constraint_neighborhood: 'type',
  explain_field_short_behavior_preference: 'activity',
  explain_field_short_outcome_pair: 'past find',
  explain_field_short_related_guess: 'guess',
  explain_content_related: 'Related to your clue',
  explain_reason_constraint_neighborhood: 'Fits this type in your vault',
  explain_reason_behavior_preference: 'Ranked from your browsing activity',
  explain_reason_field_contains: 'Found “$2” in $1',
  explain_reason_field_related: 'Related via $1',
  explain_reason_dated_note_contains: 'Found “$2” in note from $1',
  explain_reason_dated_note_related: 'Related via note from $1',
  explain_secondary_also: 'Also: $1',
  explain_reason_joiner: '; ',
  explain_list_separator: ', ',
  explain_clue_echo: 'Based on "$1"',
  explain_matched_prefix: 'Found in: $1',
  type_label_bookmark: 'Bookmark',
  type_label_excerpt: 'Highlight',
  omnibox_default_suggestion: 'Tip: Title, site, or note keyword. Fuzzy → Side Panel',
  omnibox_default_suggestion_with_shortcut:
    'Tip: Title, site, or note keyword. Fuzzy → Side Panel ($1)',
  omnibox_no_match: 'No quick match — try finding it in the Side Panel',
  omnibox_no_match_with_shortcut: 'No quick match — try finding it in the Side Panel ($1)',
  omnibox_switch_track: 'Not what you wanted? Open Side Panel',
  omnibox_switch_track_with_shortcut: 'Not what you wanted? Open Side Panel ($1)',
  omnibox_type_bookmark: 'Bookmark',
  omnibox_type_excerpt: 'Excerpt',
  omnibox_duplicate_count: '$1 similar',
  recall_card_saved: 'Saved $1',
  recall_card_last_visited: 'Last visited $1',
  recall_card_saved_just_now: 'Just saved',
  recall_card_match_reason_aria: 'Why this fits: $1',
  relative_time_just_now: 'just now',
  relative_time_minutes_ago: '$1m ago',
  relative_time_hours_ago: '$1h ago',
  relative_time_yesterday: 'Yesterday $1',
  relative_time_day_before_yesterday: 'Day before yesterday $1',
  relative_time_days_ago: '$1 days ago',
  relative_time_month_day: '$1/$2',
  relative_time_year_month_day: '$1-$2-$3',
  command_title_open_recall: 'Show or hide Yiveno',
  command_title_open_vault: 'Open Vault',
  command_title_open_settings: 'Open Settings',
  command_title_save_selection: 'Save Selected Text',
  command_title_save_selection_with_note: 'Save Selected Text With Note',
  command_voice_recall_open: 'Find by voice',
  command_shortcut_unset: 'Not set'
}

/** Replace `$1` / `$2` placeholders using substitutions. */
export const testTranslateEn: TranslateFn = (key, substitutions) => {
  let text = EN[key] ?? key
  const values =
    substitutions === undefined
      ? []
      : Array.isArray(substitutions)
        ? substitutions
        : [substitutions]
  values.forEach((value, index) => {
    text = text.split(`$${index + 1}`).join(value)
  })
  return text
}
