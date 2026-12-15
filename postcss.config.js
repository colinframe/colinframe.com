// The old gulpfile declared a similar chain but could not run at all: it used
// gulp 3 task syntax against a gulp 5 dependency, and gulp-nodemon pulled in a
// graceful-fs that will not load on current Node.
module.exports = {
  plugins: [
    require('postcss-easy-import'),                          // @import "global.css"
    require('postcss-custom-properties')({preserve: false}), // substitute var() in place
    require('autoprefixer'),
    require('cssnano'),
  ],
};
