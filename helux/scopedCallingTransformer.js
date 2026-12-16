const { transform } = require('@expo/metro-config/babel-transformer');

// The app-review engine package predates the scoped calling fix in PR #32.
// Compile the Helux client against the scoped table without altering the package archive.
const affected = /[/\\]@reign[/\\]phone-engine[/\\]src[/\\](services[/\\]supabase|features[/\\]calling[/\\]CallService)\.ts$/;

module.exports.transform = input => transform({
  ...input,
  src: affected.test(input.filename) ? input.src.replace(/'app_calls'/g, "'phone_app_calls'") : input.src,
});
