# What GitHub Actions may do. The role already exists and trusts only the main
# branch. It can't change IAM, so it can't give itself more access.

data "aws_iam_policy_document" "ci" {
  statement {
    sid       = "ListState"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.state.arn]
  }

  statement {
    sid       = "State"
    actions   = ["s3:GetObject", "s3:PutObject"]
    resources = ["${aws_s3_bucket.state.arn}/site/terraform.tfstate"]
  }

  statement {
    sid       = "StateLock"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.state.arn}/site/terraform.tfstate.tflock"]
  }

  statement {
    sid       = "BucketTags"
    actions   = ["s3:ListTagsForResource", "s3:TagResource"]
    resources = ["arn:aws:s3:::marciogh-knowledge"]
  }

  statement {
    sid       = "ListSite"
    actions   = ["s3:ListBucket"]
    resources = ["arn:aws:s3:::marciogh.com"]
  }

  statement {
    sid       = "PublishSite"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["arn:aws:s3:::marciogh.com/app/*"]
  }

  # Settings of the documents bucket, but not the documents in it.
  statement {
    sid = "DocumentsBucket"
    actions = [
      "s3:CreateBucket",
      "s3:ListBucket",
      "s3:GetBucket*",
      "s3:PutBucket*",
      "s3:Get*Configuration",
      "s3:Put*Configuration",
    ]
    resources = ["arn:aws:s3:::marciogh-knowledge"]
  }

  statement {
    sid = "NamedResources"
    actions = [
      "lambda:*",
      "dynamodb:*",
      "sqs:*",
      "logs:*",
      "s3vectors:*",
    ]
    resources = [
      "arn:aws:lambda:${local.region}:${local.account}:function:marciogh-*",
      "arn:aws:dynamodb:${local.region}:${local.account}:table/marciogh-*",
      "arn:aws:sqs:${local.region}:${local.account}:marciogh-*",
      "arn:aws:logs:${local.region}:${local.account}:log-group:/aws/lambda/marciogh-*",
      "arn:aws:s3vectors:${local.region}:${local.account}:bucket/marciogh-*",
    ]
  }

  # These have no name to match on, or can only be listed for the whole account.
  statement {
    sid = "UnnamedResources"
    actions = [
      "lambda:*EventSourceMapping*",
      "lambda:ListTags",
      "lambda:TagResource",
      "logs:DescribeLogGroups",
      "bedrock:*KnowledgeBase*",
      "bedrock:*DataSource*",
      "bedrock:ListTagsForResource",
      "bedrock:TagResource",
      "cloudfront:Get*",
      "cloudfront:List*",
      "cloudfront:UpdateDistribution",
      "cloudfront:CreateInvalidation",
      "cloudfront:*Function",
      "cloudfront:*OriginAccessControl",
      "cloudfront:TagResource",
      "pricingplanmanager:*",
    ]
    resources = ["*"]
  }

  statement {
    sid     = "Firewall"
    actions = ["wafv2:*"]
    resources = [
      "arn:aws:wafv2:us-east-1:${local.account}:global/webacl/marciogh-*",
      "arn:aws:wafv2:us-east-1:${local.account}:global/managedruleset/*",
    ]
  }

  statement {
    sid     = "PassRoles"
    actions = ["iam:PassRole"]
    resources = [
      aws_iam_role.chat.arn,
      aws_iam_role.sync.arn,
      aws_iam_role.knowledge.arn,
    ]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["lambda.amazonaws.com", "bedrock.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "ci" {
  name   = "deploy"
  role   = "github-actions-marciogh.com"
  policy = data.aws_iam_policy_document.ci.json
}
