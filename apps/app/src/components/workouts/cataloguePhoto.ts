import { Platform } from 'react-native'

/** The catalogue's photos are not ours to ship in a store app: only the web shows them. */
export const showsCataloguePhotos = () => Platform.OS === 'web'

/** The only way a screen gets at `image_url` and `image_url_end`. On a phone there is none, so none is
 *  asked for: the figure, the body or the equipment stands there. A person's own photo is not one of these. */
export const cataloguePhoto = (url: string | undefined) => (showsCataloguePhotos() ? url : undefined)
