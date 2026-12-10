import type { Messages } from '../types'

export const en = {
  title: 'My profile',
  subtitle: 'Your account details and workbench preferences.',
  account: 'Account',
  preferences: 'Preferences',
  fullName: 'Full name',
  email: 'Email',
  role: 'Role',
  emailHint: 'Ask an admin to change your email.',
  language: 'Language',
  languageHint: 'The language the workbench is shown in. Saved to your profile, so it follows you to any device.',
  security: 'Security',
  changePasswordHint: 'Update the password you sign in with.',
  saved: 'Profile saved',
  nameRequired: 'Full name is required',
  loadFailed: 'Could not load your profile',
}

export const es: Messages<typeof en> = {
  title: 'Mi perfil',
  subtitle: 'Los datos de su cuenta y sus preferencias de la mesa de trabajo.',
  account: 'Cuenta',
  preferences: 'Preferencias',
  fullName: 'Nombre completo',
  email: 'Correo electrónico',
  role: 'Rol',
  emailHint: 'Pida a un administrador que cambie su correo electrónico.',
  language: 'Idioma',
  languageHint: 'El idioma en que se muestra la mesa de trabajo. Se guarda en su perfil, así que lo acompaña en cualquier dispositivo.',
  security: 'Seguridad',
  changePasswordHint: 'Actualice la contraseña con la que inicia sesión.',
  saved: 'Perfil guardado',
  nameRequired: 'El nombre completo es obligatorio',
  loadFailed: 'No se pudo cargar su perfil',
}
