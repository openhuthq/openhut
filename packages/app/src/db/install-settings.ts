import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { InstallSettings, type UpdateInstallSettings } from '@openhut/common/team/team.ts'
import { request } from '@/lib/api-client'
import { INSTALL_SETTINGS_KEY, ME_KEY, SETUP_KEY } from '@/lib/query-keys'

export function useInstallSettings(enabled = true) {
  return useQuery({ queryKey: INSTALL_SETTINGS_KEY, queryFn: () => request({ schema: InstallSettings, path: '/api/settings' }), enabled })
}

export function useUpdateInstallSettings() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateInstallSettings) => request({ schema: InstallSettings, path: '/api/settings', method: 'PATCH', body }),
    onMutate: async (body) => {
      await client.cancelQueries({ queryKey: INSTALL_SETTINGS_KEY })
      const before = client.getQueryData<InstallSettings>(INSTALL_SETTINGS_KEY)
      client.setQueryData<InstallSettings>(INSTALL_SETTINGS_KEY, (settings) => settings && {
        ...settings,
        usageData: body.usageData ?? settings.usageData,
        githubFooter: body.githubFooter ?? settings.githubFooter,
        google: { ...settings.google, signIn: body.googleSignIn ?? settings.google.signIn },
      })
      return { before }
    },
    onError: (_error, _input, saved) => client.setQueryData(INSTALL_SETTINGS_KEY, saved?.before),
    onSuccess: (saved, body) => {
      client.setQueryData(INSTALL_SETTINGS_KEY, saved)
      if (body.passwordSignIn !== undefined || body.googleSignIn !== undefined || body.smtpHost !== undefined) void client.invalidateQueries({ queryKey: SETUP_KEY })
      if (body.website !== undefined || body.name !== undefined || body.timeZone !== undefined) void client.invalidateQueries({ queryKey: ME_KEY })
    },
  })
}
