const { copyFileSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins')

module.exports = (config) => {
  config = withAndroidManifest(config, (manifest) => {
    const app = manifest.modResults.manifest.application[0]
    app.$['android:networkSecurityConfig'] = '@xml/smf_network_security'
    return manifest
  })

  return withDangerousMod(config, ['android', (mod) => {
    const xmlDir = join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml')
    mkdirSync(xmlDir, { recursive: true })
    copyFileSync(join(__dirname, 'smf-network-security.xml'), join(xmlDir, 'smf_network_security.xml'))
    return mod
  }])
}
