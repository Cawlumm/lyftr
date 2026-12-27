// Whose work is in the app. A plain list: a new entry is a line here and its title under
// settings.credits.<id> in every locale, with a `text` there when it says something in words.
// A `notice` is a copyright line, the same in every language.

export const OFF_TERMS_URL = 'https://world.openfoodfacts.org/terms-of-use'

type Credit = { links: readonly (readonly [string, string])[] } & (
  { id: 'food' | 'exercises' | 'app' | 'health'; notice?: undefined }
  | { id: 'figure' | 'icons' | 'fonts'; notice: string }
)

export const CREDITS: readonly Credit[] = [
  { id: 'food', links: [['Open Food Facts', OFF_TERMS_URL], ['ODbL', 'https://opendatacommons.org/licenses/odbl/1-0/'], ['CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/']] },
  { id: 'exercises', links: [['GitHub', 'https://github.com/Cawlumm/open-exercise-db']] },
  { id: 'figure', notice: 'react-native-body-highlighter, Copyright (c) 2022 ELABBASSI Hicham, MIT License.', links: [['GitHub', 'https://github.com/HichamELBSI/react-native-body-highlighter']] },
  { id: 'icons', notice: 'Lucide, Copyright (c) Lucide Contributors 2022, ISC License. Parts from Feather, Copyright (c) Cole Bemis 2013-2022, MIT License.', links: [['Lucide', 'https://lucide.dev/license']] },
  { id: 'fonts', notice: 'Outfit, Copyright 2021 The Outfit Project Authors, and Plus Jakarta Sans, Copyright 2020 The Plus Jakarta Sans Project Authors, SIL Open Font License 1.1.', links: [['OFL 1.1', 'https://openfontlicense.org']] },
  { id: 'app', links: [['GitHub', 'https://github.com/Cawlumm/lyftr'], ['AGPL-3.0', 'https://www.gnu.org/licenses/agpl-3.0.html']] },
  { id: 'health', links: [] },
]
