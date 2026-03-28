// Game registry — maps game ID to game module

const songGuess = require('./song-guess');
const trivia = require('./trivia');

const games = new Map();
games.set(songGuess.id, songGuess);
games.set(trivia.id, trivia);

module.exports = games;
