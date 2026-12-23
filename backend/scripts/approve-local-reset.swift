import Foundation
import LocalAuthentication

// Only macOS sees the device credential. FleetMind receives an approval result.
let context = LAContext()
let policy = LAPolicy.deviceOwnerAuthentication
guard context.canEvaluatePolicy(policy, error: nil) else { exit(2) }
guard let email = readLine(), !email.isEmpty else { exit(3) }
let reason = "approve a local FleetMind password reset for \(email). Cancel if you didn't request this."
context.evaluatePolicy(policy, localizedReason: reason) { approved, _ in
    if approved {
        print("approved")
        exit(0)
    }
    exit(1)
}
dispatchMain()
