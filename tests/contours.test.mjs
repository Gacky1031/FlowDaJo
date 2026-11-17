import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

test("Gaussian contour estimates stay smooth, conserve mass and ignore off-scale events", () => {
  const script = String.raw`
    assign("%||%",function(x,y)if(is.null(x))y else x)
    dispatch <- function(req)NULL
    source("r/worksheet.R")
    set.seed(81)
    x<-rnorm(4000);y<-rnorm(4000,sd=.65)
    estimate<-function(bins=128) density_grid(x,y,c(-4,4),c(-3,3),bins,TRUE,10)
    d<-estimate()
    stopifnot(abs(sum(d$z)-length(x))<1e-7,length(d$levels)==9,
      all(is.finite(d$z)),all(d$z>=0),length(d$contours)>=9,length(d$contours)<25)
    for(line in d$contours) {
      stopifnot(abs(line$x[1]-tail(line$x,1))<1e-8,
        abs(line$y[1]-tail(line$y,1))<1e-8)
    }
    # Half-mass isodensity of an elliptical Gaussian should be one smooth ring.
    halfway<-which.min(abs(unlist(d$massFractions)-.5))
    ring<-Filter(function(line)abs(line$level-unlist(d$levels)[halfway])<1e-10,d$contours)
    stopifnot(length(ring)==1)
    radius<-sqrt(ring[[1]]$x^2+(ring[[1]]$y/.65)^2)
    stopifnot(sd(radius)/mean(radius)<.12)
    coarse<-estimate(64)
    half_coarse<-which.min(abs(unlist(coarse$massFractions)-.5))
    other<-Filter(function(line)abs(line$level-unlist(coarse$levels)[half_coarse])<1e-10,coarse$contours)[[1]]
    radius_coarse<-sqrt(other$x^2+(other$y/.65)^2)
    stopifnot(abs(mean(radius)-mean(radius_coarse))/mean(radius)<.05)
    far<-density_grid(c(x,rep(100,5000)),c(y,rep(100,5000)),c(-4,4),c(-3,3))
    stopifnot(isTRUE(all.equal(d$z,far$z)))
    empty<-density_grid(numeric(),numeric(),c(0,1),c(0,1))
    stopifnot(sum(empty$z)==0,length(empty$contours)==0)
  `;
  const mac = process.platform === "darwin";
  execFileSync(resolve(mac ? "src-tauri/runtime/R/bin/exec/R" : "src-tauri/runtime/R/bin/Rscript.exe"),
    mac ? ["--vanilla", "--slave"] : ["--vanilla", "-"], {
      input: script,
      env: { ...process.env, R_HOME: resolve("src-tauri/runtime/R"), R_LIBS_USER: resolve("src-tauri/runtime/R/library") },
    });
});
