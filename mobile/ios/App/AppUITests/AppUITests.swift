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

    // Named to run after the owner's test: the owner should see this client before they are gone.
    func testTheClientFindsStudioSignsInAndDeletesTheirAccount() {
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
        fill(web.secureTextFields.firstMatch, "moth-test-9")
        hideKeyboard()
        let sure = web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", "I understand this")).firstMatch
        if !sure.waitForExistence(timeout: 5) { stop("No confirmation box") }
        sure.tap()
        tap("Delete for good")
        if !button("Change studio").waitForExistence(timeout: 20) { stop("Deleting should sign the person out") }
        picture("9-after-delete")
    }

    func testOwnerSeesTheirPlaces() {
        chooseStudio()
        signIn("founder@example.com")
        if !words("Forearm").waitForExistence(timeout: 30) { stop("The first card never loaded") }
        sleep(2)
        picture("10-home-owner")
        for (index, place) in ["Books", "Inbox", "Hub"].enumerated() {
            openPlace(place, pictureOfMenu: index == 0 ? "10b-menu-owner" : nil)
            if place == "Inbox", !button("Sam Field").waitForExistence(timeout: 25) { stop("The conversation never loaded") }
            sleep(6)
            picture("\(11 + index)-\(place.lowercased())-owner")
        }
        // The AI helpers ask before they send anything.
        let ask = web.textFields.matching(NSPredicate(format: "label BEGINSWITH[c] %@ OR placeholderValue BEGINSWITH[c] %@", "Ask ", "Ask ")).firstMatch
        if !ask.waitForExistence(timeout: 10) { stop("No Ask box") }
        fill(ask, "Who is next?\n")
        if !button("Allow AI helpers").waitForExistence(timeout: 15) { stop("No AI question") }
        sleep(2)
        picture("13b-ai-question")
        tap("Not now")
        app.terminate()
        app.launch()
        openPlace("Hub", pictureOfMenu: nil)
        sleep(3)
        web.swipeUp()
        let website = button("Your website")
        if !website.waitForExistence(timeout: 10) { stop("No website button") }
        website.tap()
        if !words("Your website").waitForExistence(timeout: 20) { stop("The website builder did not open") }
        sleep(3)
        picture("14-website-owner")
        button("Back").tap()
        signOut()
    }

    // MARK: Steps

    private func chooseStudio() {
        // Still signed in, or a studio kept, from the last test: leave first.
        if button(startingWith: "Menu").waitForExistence(timeout: 15) { signOut() }
        if button("Change studio").waitForExistence(timeout: 6) { button("Change studio").tap() }
        let address = web.textFields.firstMatch
        if !address.waitForExistence(timeout: 60) { stop("The studio picker never appeared") }
        picture("1-find-your-studio")
        fill(address, "moth\n")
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
        fill(field, email)
        fill(web.secureTextFields.firstMatch, "moth-test-9\n")
        sleep(3)
        picture("4-opening")
        let notNow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Not Now"]
        if notNow.waitForExistence(timeout: 3) { notNow.tap() }
        sleep(10)
    }

    private func openPlace(_ place: String, pictureOfMenu: String?) {
        for attempt in 1...2 {
            let menu = button(startingWith: "Menu")
            if menu.waitForExistence(timeout: attempt == 1 ? 40 : 3) { menu.tap() }
            let item = button(startingWith: place)
            if !item.waitForExistence(timeout: 5) { stop("No \(place) in Menu") }
            sleep(1)
            if let pictureOfMenu, attempt == 1 { picture(pictureOfMenu) }
            item.tap()
            if button(startingWith: "Menu").waitForExistence(timeout: 5) { return }
        }
        stop("\(place) did not open")
    }

    private func signOut() {
        openAccountMenu()
        menuRow("Sign out").tap()
        if !button("Change studio").waitForExistence(timeout: 20) { stop("Sign out did nothing") }
    }

    private func openAccountMenu() {
        // A button that opens a menu is a pop-up button to the phone.
        let account = web.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@", "Profile and settings")).firstMatch
        if !account.waitForExistence(timeout: 20) { stop("No account button") }
        account.tap()
        sleep(1)
    }

    private func menuRow(_ label: String) -> XCUIElement {
        let row = web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", label)).firstMatch
        if !row.waitForExistence(timeout: 10) { stop("No \(label) row") }
        return row
    }

    private func openAppAndPrivacy() {
        openAccountMenu()
        let row = menuRow("App and privacy")
        picture("5b-account-menu")
        row.tap()
        if !words("This phone").waitForExistence(timeout: 15) { stop("App and privacy did not open") }
        sleep(1)
    }

    /// The page moves up to make room for the keyboard; type only once it has settled.
    private func fill(_ field: XCUIElement, _ text: String) {
        field.tap()
        _ = app.keyboards.firstMatch.waitForExistence(timeout: 8)
        sleep(1)
        field.tap()
        field.typeText(text)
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

    private func button(startingWith label: String) -> XCUIElement {
        web.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] %@", label)).firstMatch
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
