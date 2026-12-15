# Created by hand before the first `terraform init`, because the state lives in it.
import {
  to = aws_s3_bucket.state
  id = "marciogh-terraform-state"
}

resource "aws_s3_bucket" "state" {
  bucket = "marciogh-terraform-state"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
