const {withGradleProperties} = require('expo/config-plugins');

// Preserve the native-library loading fix when Expo regenerates android/.
module.exports = function withNativeLibraryPackaging(config) {
  return withGradleProperties(config, mod => {
    const property = mod.modResults.find(item => item.type === 'property' && item.key === 'expo.useLegacyPackaging');
    if (property) property.value = 'true';
    else mod.modResults.push({type: 'property', key: 'expo.useLegacyPackaging', value: 'true'});
    return mod;
  });
};
