import XCTest

/// Walks the app the way a new client would, against a studio running on this machine
/// (mobile/e2e), and keeps a picture of every screen.
final class AppUITests: XCTestCase {
    private let app = XCUIApplication()
    private var web: XCUIElement { app.webViews.firstMatch }

    override func setUp() {
        continueAfterFailure = false
        app.launch()
    }

    func testClientFindsStudioSignsInAndDeletesTheirAccount() {
        chooseStudio()
        signIn("collector@example.com")
        picture("5-home-client")

        openAppAndPrivacy()
        picture("6-app-and-privacy")
        web.swipeUp()
        picture("7-report")
        web.swipeUp()
        tap("Delete my account")
        if !words("The studio has to keep").waitForExistence(timeout: 20) { stop("No deletion terms") }
        web.swipeUp()
        picture("8-delete")
        let password = web.secureTextFields.firstMatch
        password.tap()
        password.typeText("moth-test-9")
        hideKeyboard()
        web.switches.allElementsBoundByIndex.last?.tap()
        tap("Delete for good")
        if !button("Change studio").waitForExistence(timeout: 20) { stop("Deleting should sign the person out") }
        picture("9-after-delete")
    }

    func testOwnerSeesTheirPlaces() {
        chooseStudio()
        signIn("founder@example.com")
        picture("10-home-owner")
        for (index, place) in ["Books", "Courier", "Hub"].enumerated() {
            let tab = button(place)
            guard tab.waitForExistence(timeout: 5), tab.isHittable else { continue }
            tab.tap()
            sleep(2)
            picture("\(11 + index)-\(place.lowercased())-owner")
        }
    }

    // MARK: Steps

    private func chooseStudio() {
        // A studio kept from the last test: leave it first.
        if button("Change studio").waitForExistence(timeout: 6) { button("Change studio").tap() }
        let address = web.textFields.firstMatch
        if !address.waitForExistence(timeout: 60) { stop("The studio picker never appeared") }
        picture("1-find-your-studio")
        address.tap()
        address.typeText("moth\n")
        if !button("Continue").waitForExistence(timeout: 20) { stop("The studio was not found") }
        picture("2-is-this-your-studio")
        button("Continue").tap()
        if !button("Change studio").waitForExistence(timeout: 30) { stop("Sign-in never appeared") }
        sleep(3)
        picture("3-sign-in")
    }

    private func signIn(_ email: String) {
        let field = web.textFields.firstMatch
        XCTAssert(field.waitForExistence(timeout: 20))
        field.tap()
        field.typeText(email)
        let password = web.secureTextFields.firstMatch
        password.tap()
        password.typeText("moth-test-9\n")
        sleep(3)
        picture("4-opening")
        let notNow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Not Now"]
        if notNow.waitForExistence(timeout: 3) { notNow.tap() }
        sleep(10)
    }

    private func openAppAndPrivacy() {
        let account = button("Profile and settings")
        if !account.waitForExistence(timeout: 20) { stop("No account button") }
        account.tap()
        let row = button("App and privacy")
        if !row.waitForExistence(timeout: 10) { stop("No App and privacy row") }
        picture("5b-account-menu")
        row.tap()
        if !words("This phone").waitForExistence(timeout: 15) { stop("App and privacy did not open") }
        sleep(1)
    }

    private func tap(_ label: String) {
        let item = button(label)
        if !item.waitForExistence(timeout: 15) { stop("No \(label)") }
        item.tap()
    }

    /// The design system sets labels in capitals, and that is what the phone reads out.
    private func button(_ label: String) -> XCUIElement {
        web.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", label)).firstMatch
    }

    private func words(_ label: String) -> XCUIElement {
        web.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", label)).firstMatch
    }

    private func hideKeyboard() {
        let done = app.buttons["Done"].firstMatch
        if done.exists, done.isHittable { done.tap() }
    }

    /// Fail with a picture and the words on the screen.
    private func stop(_ reason: String) {
        picture("0-stopped-here")
        let words = web.staticTexts.allElementsBoundByIndex.map(\.label) + web.buttons.allElementsBoundByIndex.map { "[\($0.label)]" }
        XCTFail("\(reason). On screen: \(words.joined(separator: " | ")). Typed: \(web.textFields.firstMatch.exists ? String(describing: web.textFields.firstMatch.value) : "-")")
    }

    private func picture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
