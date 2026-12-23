# RF-002: QR Code Scan

> **Status:** ativo no PWA, com diferenças: depois do QR vem o GPS (não a selfie) e não há botão de lanterna.

## Requirement
Workers must scan a static QR Code in the kitchen to validate their clock-in/out.

## Acceptance Criteria
- Camera activates with back-facing QR scanner, filling the screen
- Scanned value is validated against QR_CODE_VALUE constant
- Invalid QR shows error with haptic feedback
- Valid QR proceeds to selfie capture
- Flashlight toggle available during scanning

## Priority
Must-have
