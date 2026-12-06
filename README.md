# Cup Game for Jibo

Find Jibo's hidden marble in an animated three-cup shuffle.

## Play

1. Choose **Easy**, **Medium**, or **Hard**.
2. Watch Jibo hide and shuffle the marble.
3. Choose cup 1, 2, or 3 verbally or by tapping the screen.
4. Jibo reveals the marble and asks whether you want to play again.

Difficulty controls the shuffle time:

- Easy: 10 seconds
- Medium: 20 seconds
- Hard: 30 seconds

## Speech recognition

Cup selection uses Jibo's existing local turn speech service, following the pattern used by Jibo's Magic Eight Ball skill. The recognizer accepts one, two, three, first, second, third, and cup plus a number or number word.

## Install on BEam

Requires BEam 3.2.0 or later and working speech recognition. In **BEacon → Store → ⋯ → Upload Skill ZIP**, select the packaged ZIP, then open **Cup Game** from Jibo's menu.

To package from source:

```sh
zip jibo-cup-game.zip manifest.json icon.png README.md package.json index.html index.js game.js
```
