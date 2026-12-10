/** Same shape as T, every leaf a string. Used so each Spanish dictionary
 *  must have exactly the keys of its English one (checked by tsc). */
export type Messages<T> = {
  [K in keyof T]: T[K] extends string ? string : Messages<T[K]>
}

/** Dot paths to every string leaf of T, e.g. 'nav.customers'. */
export type Paths<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Paths<T[K], `${P}${K}.`>
}[keyof T & string]
