#!/bin/sh
set -e
cd "$(dirname "$0")"
VITE_PHONE_DEV_LINKS=1 npm --prefix ../app run build
npx cap sync ios
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/DerivedData build -quiet
echo "$(pwd)/ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app"
